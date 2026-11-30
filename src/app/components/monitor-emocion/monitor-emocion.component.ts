import { Component, OnInit, OnDestroy, Inject, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { WearableService } from '../../services/wearable.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-monitor-emocion',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './monitor-emocion.component.html',
  styleUrls: ['./monitor-emocion.component.css']
})
export class MonitorEmocionComponent implements OnInit, OnDestroy {
  bpmActual: number = 0;
  pulsoBasal: number = 70;
  conectado: boolean = false;
  nombreDispositivo: string = 'Sin vincular';
  zonaActual: { nombre: string; clase: string; color: string } = {
    nombre: 'SIN LECTURA',
    clase: 'zona-inactiva',
    color: '#718096'
  };

  // Métricas acumuladas de la sesión
  picoMaximo: number = 0;
  promedioBpm: number = 0;
  private lecturasHistoricas: number[] = [];

  // Cronómetro de sesión
  segundosTranscurridos: number = 0;
  tiempoFormateado: string = '00:00';

  // Datos para la gráfica de onda continua (ECG / Waveform)
  puntosEcg: string = '';
  private historialOnda: number[] = [];

  // Estado de vibración/tensión en DOM
  esZonaCritica: boolean = false;

  private subscripciones = new Subscription();
  private cronometroTimer: any = null;
  private ondaTimer: any = null;

  constructor(
    public wearableService: WearableService,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {}

  ngOnInit(): void {
    // Inicializar puntos base para el osciloscopio ECG
    for (let i = 0; i < 40; i++) {
      this.historialOnda.push(70);
    }
    this.generarPathEcg();

    if (isPlatformBrowser(this.platformId)) {
      this.iniciarCronometro();

      this.ondaTimer = setInterval(() => {
        this.avanzarOndaEcg();
      }, 150);
    }

    this.subscripciones.add(
      this.wearableService.conectado$.subscribe((estado) => {
        this.conectado = estado;
        if (!estado) {
          this.bpmActual = 0;
          this.esZonaCritica = false;
        }
      })
    );

    this.subscripciones.add(
      this.wearableService.dispositivo$.subscribe((disp) => {
        this.nombreDispositivo = disp?.nombre || 'Sin vincular';
      })
    );

    // Suscripción al ritmo cardíaco real proveniente del emulador o dispositivo físico
    this.subscripciones.add(
      this.wearableService.bpm$.subscribe((bpm) => {
        if (bpm > 0) {
          this.bpmActual = bpm;
          this.actualizarMetricas(bpm);
          this.esZonaCritica = bpm > 95;
        } else {
          this.bpmActual = 0;
          this.esZonaCritica = false;
        }
      })
    );

    // Suscripción a la zona cromática de emoción
    this.subscripciones.add(
      this.wearableService.zonaEmocion$.subscribe((zona) => {
        this.zonaActual = zona;
      })
    );

    // Suscripción al pulso basal
    this.subscripciones.add(
      this.wearableService.pulsoBasal$.subscribe((basal) => {
        this.pulsoBasal = basal;
      })
    );
  }

  ngOnDestroy(): void {
    if (this.cronometroTimer) clearInterval(this.cronometroTimer);
    if (this.ondaTimer) clearInterval(this.ondaTimer);
    this.subscripciones.unsubscribe();
  }

  private iniciarCronometro(): void {
    this.cronometroTimer = setInterval(() => {
      this.segundosTranscurridos++;
      const minutos = Math.floor(this.segundosTranscurridos / 60);
      const segs = this.segundosTranscurridos % 60;
      this.tiempoFormateado = `${String(minutos).padStart(2, '0')}:${String(segs).padStart(2, '0')} MIN`;
    }, 1000);
  }

  private actualizarMetricas(bpm: number): void {
    this.lecturasHistoricas.push(bpm);
    if (bpm > this.picoMaximo) {
      this.picoMaximo = bpm;
    }

    const suma = this.lecturasHistoricas.reduce((a, b) => a + b, 0);
    this.promedioBpm = Math.round(suma / this.lecturasHistoricas.length);
  }

  // Generador visual de onda ECG a partir de las lecturas reales recibidas
  private avanzarOndaEcg(): void {
    if (!this.conectado || this.bpmActual <= 0) {
      // Línea isoeléctrica plana cuando no hay telemetría activa
      this.historialOnda.shift();
      this.historialOnda.push(70);
      this.generarPathEcg();
      return;
    }

    const bpm = this.bpmActual;
    const tick = this.segundosTranscurridos * 6 + (this.historialOnda.length % 6);
    let variacion = Math.sin(tick * 0.8) * 3;

    if (this.historialOnda.length % 7 === 0) {
      variacion = (bpm / 100) * 28;
    } else if (this.historialOnda.length % 7 === 1) {
      variacion = -10;
    }

    const nuevoPunto = bpm + variacion;
    this.historialOnda.shift();
    this.historialOnda.push(nuevoPunto);
    this.generarPathEcg();
  }

  private generarPathEcg(): void {
    const width = 500;
    const height = 180;
    const pasoX = width / (this.historialOnda.length - 1);

    const puntos = this.historialOnda.map((val, idx) => {
      const x = Math.round(idx * pasoX);
      const normalizado = Math.max(0, Math.min(1, (val - 50) / 100));
      const y = Math.round(height - (normalizado * (height - 30) + 15));
      return `${x},${y}`;
    });

    this.puntosEcg = puntos.join(' ');
  }

  get rotacionAguja(): number {
    if (!this.conectado || this.bpmActual <= 0) {
      return -120;
    }
    const minBpm = 50;
    const maxBpm = 150;
    const clamped = Math.max(minBpm, Math.min(maxBpm, this.bpmActual));
    const ratio = (clamped - minBpm) / (maxBpm - minBpm);
    return -120 + ratio * 240;
  }
}
