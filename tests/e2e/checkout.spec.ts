import { test, expect } from '@playwright/test';

test('E2E: Iniciar sesión, agregar ETB al carrito, completar Checkout y verificar en Mis Compras', async ({ page }) => {
  // 1. Iniciar sesión con cuenta de prueba QA (sin datos sensibles reales)
  await page.goto('https://totocards-frontend.vercel.app/login');
  await page.fill('input[formControlName="email"]', 'cuenta.qa@totocards.test');
  await page.fill('input[formControlName="password"]', 'QaTesting123');
  await page.click('button[type="submit"]');

  // 2. Verificar redirección a /catalogo y seleccionar producto disponible
  await expect(page).toHaveURL(/\/catalogo/);
  await page.locator('.add-to-cart-btn, button:has-text("Añadir")').first().click();

  // 3. Navegar a /checkout y llenar formulario de entrega
  await page.goto('https://totocards-frontend.vercel.app/checkout');
  await page.fill('#nombreCompleto', 'Usuario Pruebas E2E');
  await page.fill('#telefono', '4421234567');
  await page.fill('#codigoPostal', '76140');
  await page.fill('#calleNumero', 'Av. Pie de la Cuesta 2501');
  await page.fill('#colonia', 'Unidad Nacional');
  await page.fill('#ciudad', 'Querétaro');

  // 4. Confirmar compra y validar generación de folio #TCG-XXXX
  await page.click('.btn-pay-now');
  await expect(page.locator('.order-code-banner')).toContainText('#TCG-');

  // 5. Navegar al historial (/pedidos) y comprobar persistencia en base de datos
  await page.click('button:has-text("Ver Mis Compras")');
  await expect(page).toHaveURL(/\/pedidos/);
  await expect(page.locator('.order-card, body')).toContainText('TCG-');
});