import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { WearableService } from '../../services/wearable.service';
import { ToastService } from '../../services/toast.service';

@Component({
  selector: 'app-dispositivos',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './dispositivos.component.html',
  styleUrls: ['./dispositivos.component.css']
})
export class DispositivosComponent {
  conectando: boolean = false;

  constructor(
    public wearableService: WearableService,
    private toastService: ToastService
  ) {}

  async vincularEmulador(): Promise<void> {
    if (this.conectando) return;
    this.conectando = true;
    try {
      const res = await this.wearableService.conectarEmulador();
      if (res.exito) {
        this.toastService.mostrar(res.mensaje, 'success');
      } else if (res.esperando) {
        this.toastService.mostrar(res.mensaje, 'info');
      } else {
        this.toastService.mostrar(res.mensaje, 'error');
      }
    } finally {
      this.conectando = false;
    }
  }

  async vincularDispositivoReal(): Promise<void> {
    if (this.conectando) return;
    this.conectando = true;
    try {
      const res = await this.wearableService.conectarDispositivoReal();
      if (res.exito) {
        this.toastService.mostrar(res.mensaje, 'success');
      } else {
        this.toastService.mostrar(res.mensaje, 'info');
      }
    } finally {
      this.conectando = false;
    }
  }

  desvincularDispositivo(): void {
    this.wearableService.desconectar();
    this.toastService.mostrar('Dispositivo desvinculado de tu sesión.', 'info');
  }

  probarVibracion(): void {
    this.wearableService.probarVibracion().subscribe({
      next: () => {
        this.toastService.mostrar('Señal háptica enviada al dispositivo Wear OS.', 'info');
      },
      error: () => {
        this.toastService.mostrar('No se pudo contactar al puente del dispositivo.', 'error');
      }
    });
  }

  recalibrarPulso(): void {
    const pulsoActual = this.wearableService.bpm$.getValue() || 70;
    this.wearableService.recalibrarPulsoBasal(pulsoActual).subscribe({
      next: () => {
        this.toastService.mostrar(`Pulso basal recalibrado a ${pulsoActual} BPM.`, 'success');
      },
      error: () => {
        this.toastService.mostrar(`Pulso basal ajustado localmente a ${pulsoActual} BPM.`, 'info');
      }
    });
  }
}
