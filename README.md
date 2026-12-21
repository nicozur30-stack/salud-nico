# Salud & Entrenamiento — Nicolás Zurschmitten

Proyecto privado unificado que integra:

- **[index.html](index.html)** — Hub principal con acceso rápido a todos los módulos.
- **[big-boss.html](big-boss.html)** — App de entrenamiento, alimentación, sueño, peso, agua/cafeína y *Arco Largo* (actualizada a **v3.2 Pro-T3 & Testosterona**: 170 g proteína, 150–185 g carbohidratos, ~2.300 kcal).
- **[panel_salud.html](panel_salud.html)** — Panel interactivo de análisis clínicos (2018–2026) y ecografías tiroideas (2020–2026).
- **[guia_accion.html](guia_accion.html)** — Guía de acción de 12 semanas para mitigar la progresión tiroidea (Hashimoto / T3 baja), optimizar la testosterona y preparar una segunda opinión endocrinológica.
- **[datos_salud.json](datos_salud.json)** — Base estructurada en JSON de todos los laboratorios y ecografías.
- **[sync_drive.ps1](sync_drive.ps1)** — Script PowerShell para sincronizar nuevos estudios desde la carpeta de Google Drive `ESTUDIOS NICO` hacia `estudios/` (ignorada por Git por privacidad).

## Privacidad

- Este repositorio **debe mantenerse siempre PRIVADO**.
- Los archivos crudos de laboratorio (`estudios/`, `*.pdf`, `*.jpg`, `*.jpeg`) están excluidos vía `.gitignore` para evitar subir documentos con DNI o imágenes médicas a GitHub.

## Sincronización con Google Drive

Cuando subas nuevos estudios a tu carpeta `ESTUDIOS NICO` en Google Drive, corré:

```powershell
powershell -ExecutionPolicy Bypass -File .\sync_drive.ps1
```
