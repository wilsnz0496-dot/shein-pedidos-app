# Mis Pedidos SHEIN (App Móvil + APK)

Aplicación móvil offline basada en `SHEIN (Copiar 2).xlsx` para gestionar pedidos mensuales, costos reales vs. cotizados, envío prorrateado diferido, abonos por cliente y respaldos.

## Estructura
- `index.html`, `styles.css`, `js/app.js`: Interfaz móvil de 4 pestañas (**Artículos**, **Clientes**, **Envío**, **Respaldo**).
- `js/calc.js`: Cálculos exactos de venta, pago real, envío por artículo (`EnvíoTotal / TotalArtículos`), ganancia neta y dinero en mano.
- `js/db.js`: Persistencia offline en `IndexedDB` con compresión de fotos y respaldo completo `.json`.
- `js/xlsx-export.js`: Generador offline de archivos Excel (`.xlsx`) con fórmulas.
- `scripts/extract_excel.py`: Script para extraer pedidos e imágenes desde un `.xlsx` al formato de datos inicial (`data/seed-data.js`).

## Probar ahora mismo en la PC o celular (Fase 1)
1. Inicia un servidor local desde esta carpeta:
   ```bash
   python3 -m http.server 8080
   ```
2. Abre `http://localhost:8080` en tu navegador (puedes activar la vista móvil con `F12`).
3. Para abrirlo desde el celular en la misma red Wi-Fi, abre `http://<IP-DE-TU-PC>:8080` en Chrome Android y toca **Agregar a pantalla de inicio**.

## Generar el archivo `.apk` (Fase 2)

### Opción 1: Automático en GitHub (sin instalar Android SDK)
1. Sube esta carpeta a un repositorio en GitHub.
2. El workflow `.github/workflows/build-apk.yml` compilará automáticamente el proyecto con Capacitor y generará `pedidos-shein-debug-apk` (`app-debug.apk`) en la pestaña **Actions**.

### Opción 2: Local en tu PC
Requiere tener instalados Node.js y Android SDK:
```bash
npm install
npm run build
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
```
El `.apk` quedará en `android/app/build/outputs/apk/debug/app-debug.apk`.
