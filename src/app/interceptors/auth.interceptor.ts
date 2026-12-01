import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { catchError, throwError } from 'rxjs';
import { Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { environment } from '../../environments/environment';

const esUrlApiPropia = (url: string): boolean => {
  if (!url) return false;
  return url.startsWith(environment.apiUrl)
    || url.startsWith('http://localhost:3000/api')
    || url.startsWith('https://totocards-backend.onrender.com/api');
};

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const platformId = inject(PLATFORM_ID);
  const router = inject(Router);
  const authService = inject(AuthService);

  let authReq = req;

  if (isPlatformBrowser(platformId) && esUrlApiPropia(req.url)) {
    const token = localStorage.getItem('tototoken');
    if (token) {
      authReq = req.clone({
        setHeaders: {
          Authorization: `Bearer ${token}`
        }
      });
    }
  }

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      if (isPlatformBrowser(platformId) && esUrlApiPropia(req.url)) {
        const esLoginORegistro = req.url.includes('/login') || req.url.includes('/registro');
        const esSesionInvalida = error.status === 401
          || (error.status === 403 && error.error?.mensaje === 'Sesión inválida o expirada.');

        if (esSesionInvalida && !esLoginORegistro) {
          authService.cerrarSesion();
          router.navigate(['/login']);
        }
      }
      return throwError(() => error);
    })
  );
};
