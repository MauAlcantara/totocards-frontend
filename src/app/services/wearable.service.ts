import { Injectable, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, firstValueFrom, map, of } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';

export type TipoVinculacion = 'ninguno' | 'emulador' | 'fisico';

export interface WearableDispositivo {
  nombre: string;
  modelo: string;
  protocolo: string;
  latenciaLectura: string;
  bateria: number | null;
  bpm: number;
  pulsoBasal: number;
  modo: string;
  ultimaLectura: string;
}

export interface ResultadoVinculacion {
  exito: boolean;
  esperando?: boolean;
  mensaje: string;
}

const DISPOSITIVO_INICIAL: WearableDispositivo = {
  nombre: 'Sin dispositivo vinculado',
  modelo: '—',
  protocolo: '—',
  latenciaLectura: '—',
  bateria: null,
  bpm: 0,
  pulsoBasal: 70,
  modo: 'DESCONECTADO',
  ultimaLectura: 'Sin conexión'
};

@Injectable({
  providedIn: 'root'
})
export class WearableService {
  private readonly STORAGE_MODO_KEY = 'totowearable_modo';
  private readonly REMOTE_FALLBACK_URL = 'https://totocards-backend.onrender.com/api/wearable';

  public bpm$ = new BehaviorSubject<number>(0);
  public bateria$ = new BehaviorSubject<number | null>(null);
  public conectado$ = new BehaviorSubject<boolean>(false);
  public esperandoEmulador$ = new BehaviorSubject<boolean>(false);
  public tipoVinculacion$ = new BehaviorSubject<TipoVinculacion>('ninguno');
  public pulsoBasal$ = new BehaviorSubject<number>(70);
  public dispositivo$ = new BehaviorSubject<WearableDispositivo>({ ...DISPOSITIVO_INICIAL });

  private pollingIntervalId: any = null;
  private intentosEsperaSinSenal: number = 0;
  private readonly MAX_INTENTOS_ESPERA = 24; // ~60 segundos máximo esperando señal del emulador
  private dispositivoBluetooth: any = null;
  private endpointEmuladorActivo: string | null = null;
  private readonly onBleDisconnected = () => this.desconectar(false);

  // Zona de emoción calculada en tiempo real según umbrales:
  // Calma: <75 | Expectativa: 75-95 | Crítica: >95
  public zonaEmocion$ = this.bpm$.pipe(
    map((bpm) => {
      if (!bpm || bpm <= 0) return { nombre: 'SIN LECTURA', clase: 'zona-inactiva', color: '#718096' };
      if (bpm < 75) return { nombre: 'ZONA CALMA', clase: 'zona-calma', color: '#3182ce' };
      if (bpm <= 95) return { nombre: 'ZONA EXPECTATIVA', clase: 'zona-expectativa', color: '#d69e2e' };
      return { nombre: 'ZONA CRÍTICA', clase: 'zona-critica', color: '#e53e3e' };
    })
  );

  constructor(
    private http: HttpClient,
    private authService: AuthService,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    if (isPlatformBrowser(this.platformId)) {
      // No reconectar ni sondear telemetría automáticamente al cargar la app o iniciar sesión;
      // la telemetría solo se activa cuando el usuario presiona explícitamente "Vincular/Conectar dispositivo".
      localStorage.removeItem(this.STORAGE_MODO_KEY);

      this.authService.estaLogueado$.subscribe((logueado) => {
        if (!logueado) {
          this.limpiarEstadoPorCierreSesion();
        }
      });
    }
  }

  public getApiUrl(): string {
    if (this.endpointEmuladorActivo) {
      return this.endpointEmuladorActivo;
    }
    if (isPlatformBrowser(this.platformId)) {
      if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
        return 'http://localhost:3000/api/wearable';
      }
    }
    return `${environment.apiUrl}/wearable`;
  }

  private obtenerCandidatosApiEmulador(): string[] {
    const principal = isPlatformBrowser(this.platformId) &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? 'http://localhost:3000/api/wearable'
      : `${environment.apiUrl}/wearable`;

    if (principal !== this.REMOTE_FALLBACK_URL) {
      return [principal, this.REMOTE_FALLBACK_URL];
    }
    return [principal];
  }

  private esTelemetriaReciente(data: any): boolean {
    if (!data) return false;
    if (typeof data.emuladorActivo === 'boolean') {
      return data.emuladorActivo;
    }
    if (!data.ultimaLectura) return false;
    const ts = new Date(data.ultimaLectura).getTime();
    if (isNaN(ts)) return false;
    return (Date.now() - ts) <= 15000 && Number(data.bpm) > 0;
  }

  private async buscarTelemetriaEmulador(): Promise<{ data: any; url: string } | null> {
    const candidatos = this.endpointEmuladorActivo
      ? [this.endpointEmuladorActivo]
      : this.obtenerCandidatosApiEmulador();

    for (const url of candidatos) {
      try {
        const data = await firstValueFrom(this.http.get<any>(`${url}/telemetria`));
        if (this.esTelemetriaReciente(data)) {
          return { data, url };
        }
      } catch {
        // Intentar siguiente candidato si existe
      }
    }
    return null;
  }

  private aplicarDatosEmulador(data: any, url: string): void {
    this.endpointEmuladorActivo = url;
    this.intentosEsperaSinSenal = 0;
    this.esperandoEmulador$.next(false);
    this.conectado$.next(true);

    const bpm = Number(data.bpm) > 0 ? Number(data.bpm) : 0;
    const bateria = data.bateria !== undefined && data.bateria !== null ? Number(data.bateria) : null;
    const basal = Number(data.pulsoBasal) > 0 ? Number(data.pulsoBasal) : this.pulsoBasal$.getValue();

    this.bpm$.next(bpm);
    this.bateria$.next(bateria);
    this.pulsoBasal$.next(basal);

    this.dispositivo$.next({
      nombre: data.dispositivo || 'Emulador Wear OS',
      modelo: data.modelo || 'Wear OS · Emulador Android Studio',
      protocolo: 'Bridge HTTP / Wear OS Emulator',
      latenciaLectura: data.latenciaMs ? `${data.latenciaMs} ms` : '120 ms',
      bateria,
      bpm,
      pulsoBasal: basal,
      modo: data.modo || 'MODO APERTURA',
      ultimaLectura: `Sincronizado: ${new Date().toLocaleTimeString()}`
    });
  }

  // Opción 1: Vincular al Emulador de Wear OS (solo cuando el usuario lo solicita explícitamente)
  public async conectarEmulador(): Promise<ResultadoVinculacion> {
    if (!isPlatformBrowser(this.platformId) || !this.authService.estaLogueado()) {
      return {
        exito: false,
        mensaje: 'Debes iniciar sesión para vincular un dispositivo wearable.'
      };
    }

    // Cerrar enlace Bluetooth previo si existía
    this.cerrarEnlaceBluetooth();
    this.detenerPollingBackend();
    this.endpointEmuladorActivo = null;
    this.intentosEsperaSinSenal = 0;

    this.tipoVinculacion$.next('emulador');

    // Registrar explícitamente al usuario autenticado como dueño del enlace wearable en el backend
    this.http.post(`${this.getApiUrl()}/estado`, { conectado: true }).subscribe({ error: () => {} });

    const resultado = await this.buscarTelemetriaEmulador();

    if (resultado) {
      this.aplicarDatosEmulador(resultado.data, resultado.url);
      this.iniciarPollingEmulador();
      return {
        exito: true,
        esperando: false,
        mensaje: 'Emulador Wear OS vinculado y sincronizado en tiempo real.'
      };
    }

    // Si el emulador aún no envía pulsos, queda a la espera limitada sin inventar datos falsos
    this.conectado$.next(false);
    this.esperandoEmulador$.next(true);
    this.bpm$.next(0);
    this.bateria$.next(null);
    this.dispositivo$.next({
      ...DISPOSITIVO_INICIAL,
      nombre: 'Emulador Wear OS (Esperando señal)',
      modelo: 'Android Studio Wear OS',
      protocolo: 'Bridge HTTP / 10.0.2.2',
      pulsoBasal: this.pulsoBasal$.getValue(),
      modo: 'ESPERANDO EMULADOR',
      ultimaLectura: 'Presiona "Conectar" en el reloj'
    });

    this.iniciarPollingEmulador();

    return {
      exito: false,
      esperando: true,
      mensaje: 'Esperando señal del Emulador Wear OS. Presiona "Conectar" en la app del reloj para completar el enlace.'
    };
  }

  private iniciarPollingEmulador(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.detenerPollingBackend();

    this.pollingIntervalId = setInterval(async () => {
      if (!this.authService.estaLogueado() || this.tipoVinculacion$.getValue() !== 'emulador') {
        this.detenerPollingBackend();
        return;
      }

      const resultado = await this.buscarTelemetriaEmulador();
      if (resultado) {
        this.aplicarDatosEmulador(resultado.data, resultado.url);
      } else {
        this.intentosEsperaSinSenal++;

        // Si se agota el tiempo de espera sin señal del reloj, detener el sondeo para no saturar la red
        if (this.intentosEsperaSinSenal >= this.MAX_INTENTOS_ESPERA) {
          this.desconectar(false);
          return;
        }

        // Si el emulador se detuvo o cerró, no mostrar BPM congelado ni simulado
        this.conectado$.next(false);
        this.esperandoEmulador$.next(true);
        this.bpm$.next(0);
        this.bateria$.next(null);
        const actual = this.dispositivo$.getValue();
        this.dispositivo$.next({
          ...actual,
          bpm: 0,
          bateria: null,
          modo: 'SIN SEÑAL DEL EMULADOR',
          ultimaLectura: 'Esperando telemetría del emulador...'
        });
      }
    }, 2500);
  }

  // Opción 2: Vincular a un Dispositivo Real mediante Web Bluetooth (BLE GATT)
  public async conectarDispositivoReal(): Promise<ResultadoVinculacion> {
    if (!isPlatformBrowser(this.platformId) || !this.authService.estaLogueado()) {
      return {
        exito: false,
        mensaje: 'Debes iniciar sesión para vincular un dispositivo wearable.'
      };
    }

    const nav = navigator as any;
    if (!nav?.bluetooth) {
      return {
        exito: false,
        mensaje: 'Tu navegador no soporta Web Bluetooth. Utiliza Google Chrome o Microsoft Edge para vincular un dispositivo real.'
      };
    }

    try {
      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ['heart_rate', 'battery_service', 0x180D, 0x180F]
      });

      // Detener sondeo de emulador antes de activar Bluetooth
      this.detenerPollingBackend();
      this.cerrarEnlaceBluetooth();
      localStorage.removeItem(this.STORAGE_MODO_KEY);

      this.dispositivoBluetooth = device;
      this.dispositivoBluetooth.addEventListener('gattserverdisconnected', this.onBleDisconnected);

      const server = await this.dispositivoBluetooth.gatt.connect();

      this.tipoVinculacion$.next('fisico');
      this.esperandoEmulador$.next(false);
      this.conectado$.next(true);
      this.bpm$.next(0);
      this.bateria$.next(null);

      const nombreReal = this.dispositivoBluetooth.name || 'Smartwatch Bluetooth BLE';
      this.dispositivo$.next({
        nombre: nombreReal,
        modelo: 'Dispositivo Físico (BLE)',
        protocolo: 'Web Bluetooth · GATT (0x180D / 0x180F)',
        latenciaLectura: 'Directa BLE',
        bateria: null,
        bpm: 0,
        pulsoBasal: this.pulsoBasal$.getValue(),
        modo: 'CONECTADO (BLE)',
        ultimaLectura: `Vinculado: ${new Date().toLocaleTimeString()}`
      });

      // Lectura de nivel de batería GATT (0x180F)
      try {
        const batteryService = await server.getPrimaryService('battery_service');
        const batteryChar = await batteryService.getCharacteristic('battery_level');
        const batteryVal = await batteryChar.readValue();
        const nivelBat = batteryVal.getUint8(0);
        this.bateria$.next(nivelBat);
        this.dispositivo$.next({
          ...this.dispositivo$.getValue(),
          bateria: nivelBat
        });

        try {
          await batteryChar.startNotifications();
          batteryChar.addEventListener('characteristicvaluechanged', (ev: any) => {
            const nuevoNivel = ev.target.value.getUint8(0);
            this.bateria$.next(nuevoNivel);
            this.dispositivo$.next({
              ...this.dispositivo$.getValue(),
              bateria: nuevoNivel
            });
          });
        } catch {
          // Algunos relojes solo permiten lectura puntual de batería sin notificaciones
        }
      } catch {
        // El dispositivo no expone servicio GATT estándar de batería
      }

      // Suscripción a ritmo cardíaco en vivo GATT (0x180D)
      let sensorCardiacoActivo = false;
      try {
        const hrService = await server.getPrimaryService('heart_rate');
        const hrChar = await hrService.getCharacteristic('heart_rate_measurement');
        await hrChar.startNotifications();
        sensorCardiacoActivo = true;

        hrChar.addEventListener('characteristicvaluechanged', (event: any) => {
          const val = event.target.value;
          const flags = val.getUint8(0);
          const bpm = (flags & 0x01) ? val.getUint16(1, true) : val.getUint8(1);
          this.bpm$.next(bpm);
          this.dispositivo$.next({
            ...this.dispositivo$.getValue(),
            bpm,
            modo: 'MONITOREANDO (BLE)',
            ultimaLectura: `Lectura BLE: ${new Date().toLocaleTimeString()}`
          });
        });
      } catch {
        sensorCardiacoActivo = false;
      }

      if (sensorCardiacoActivo) {
        return {
          exito: true,
          mensaje: `${nombreReal} vinculado correctamente. Recibiendo pulso en vivo.`
        };
      }

      return {
        exito: true,
        mensaje: `${nombreReal} vinculado por Bluetooth. Activa la transmisión de pulso en tu reloj para recibir BPM.`
      };
    } catch (error: any) {
      if (error?.name === 'NotFoundError' || error?.name === 'AbortError') {
        return {
          exito: false,
          mensaje: 'Selección de dispositivo Bluetooth cancelada.'
        };
      }
      return {
        exito: false,
        mensaje: 'No fue posible establecer el enlace Bluetooth con el dispositivo.'
      };
    }
  }

  public probarVibracion(): Observable<any> {
    if (this.tipoVinculacion$.getValue() === 'emulador' && this.conectado$.getValue()) {
      return this.http.post(`${this.getApiUrl()}/vibrar`, {});
    }
    return of({ mensaje: 'Pulso de prueba registrado' });
  }

  public recalibrarPulsoBasal(valorNuevo?: number): Observable<any> {
    const actualBpm = this.bpm$.getValue();
    const valor = valorNuevo && valorNuevo > 0 ? valorNuevo : (actualBpm > 0 ? actualBpm : 70);
    this.pulsoBasal$.next(valor);

    const actual = this.dispositivo$.getValue();
    this.dispositivo$.next({ ...actual, pulsoBasal: valor });

    if (this.tipoVinculacion$.getValue() === 'emulador') {
      return this.http.post(`${this.getApiUrl()}/calibrar`, { pulsoBasal: valor });
    }
    return of({ mensaje: 'Pulso basal recalibrado localmente', pulsoBasal: valor });
  }

  public enviarNotificacionWearable(titulo: string, mensaje: string, icono: string = 'alerta'): Observable<any> {
    if (!this.authService.estaLogueado() || !this.conectado$.getValue()) {
      return of(null);
    }
    if (this.tipoVinculacion$.getValue() === 'emulador') {
      return this.http.post(`${this.getApiUrl()}/notificacion`, { titulo, mensaje, icono, vibrar: true });
    }
    return of(null);
  }

  public desconectar(notificarServidor: boolean = true): void {
    const eraEmulador = this.tipoVinculacion$.getValue() === 'emulador';
    const url = this.getApiUrl();

    this.detenerPollingBackend();
    this.cerrarEnlaceBluetooth();

    if (isPlatformBrowser(this.platformId)) {
      localStorage.removeItem(this.STORAGE_MODO_KEY);
    }

    this.endpointEmuladorActivo = null;
    this.intentosEsperaSinSenal = 0;
    this.tipoVinculacion$.next('ninguno');
    this.esperandoEmulador$.next(false);
    this.conectado$.next(false);
    this.bpm$.next(0);
    this.bateria$.next(null);
    this.dispositivo$.next({
      ...DISPOSITIVO_INICIAL,
      pulsoBasal: this.pulsoBasal$.getValue()
    });

    if (notificarServidor && eraEmulador && isPlatformBrowser(this.platformId)) {
      this.http.post(`${url}/estado`, { conectado: false }).subscribe({
        error: () => {}
      });
    }
  }

  private limpiarEstadoPorCierreSesion(): void {
    const eraEmulador = this.tipoVinculacion$.getValue() === 'emulador';
    this.desconectar(eraEmulador);
  }

  private detenerPollingBackend(): void {
    if (this.pollingIntervalId) {
      clearInterval(this.pollingIntervalId);
      this.pollingIntervalId = null;
    }
  }

  private cerrarEnlaceBluetooth(): void {
    if (this.dispositivoBluetooth) {
      try {
        this.dispositivoBluetooth.removeEventListener('gattserverdisconnected', this.onBleDisconnected);
        if (this.dispositivoBluetooth.gatt?.connected) {
          this.dispositivoBluetooth.gatt.disconnect();
        }
      } catch {
        // Ignorar errores al cerrar GATT
      }
      this.dispositivoBluetooth = null;
    }
  }
}
