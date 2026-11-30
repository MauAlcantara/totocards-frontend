import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { WearableService } from './wearable.service';

describe('WearableService', () => {
  let service: WearableService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient()]
    });
    service = TestBed.inject(WearableService);
  });

  it('should start disconnected with no digital twin simulation', () => {
    expect(service).toBeTruthy();
    expect(service.conectado$.getValue()).toBeFalse();
    expect(service.bpm$.getValue()).toBe(0);
    expect(service.tipoVinculacion$.getValue()).toBe('ninguno');
  });
});
