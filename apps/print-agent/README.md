# Agente Local de Impresión Térmica (`@app/print-agent`)

Puente liviano en Node.js que se ejecuta en el PC de caja (Windows, Linux o Raspberry Pi) y conecta tu servidor en la nube (`https://` / `wss://`) con impresoras térmicas ESC/POS locales en red LAN (TCP puerto `9100`), sin depender de diálogos de impresión del navegador.

## 1. Requisitos
- Node.js 20+ y `pnpm` instalados en el equipo local de la sede.
- Impresora térmica conectada a la misma red LAN del PC de caja (puerto `9100` habilitado).

## 2. Configuración
1. En la aplicación web, inicia sesión como **Dueño** y ve a **Ajustes → Impresoras**.
2. Crea tu impresora de red (IP local, puerto `9100`, ancho `80mm` o `58mm` y apertura de cajón si aplica).
3. Pulsa **Generar token de agente** para la sede actual y copia el contenido en `apps/print-agent/.env`.

### Ejemplo `.env` para producción con dominio SSL (`https://` / `wss://`)

```env
API_URL=https://tudominio.com
BRANCH_ID=br_xxxxxxxxxxxxxxxx
AGENT_TOKEN=token_unico_de_tu_sede
DRY_RUN=false
```

> Si estás haciendo pruebas locales contra un certificado HTTPS autofirmado, puedes añadir `NODE_TLS_REJECT_UNAUTHORIZED=0` en `.env`. **Nunca uses esa opción en producción real.**

## 3. Compilación y ejecución manual

```bash
pnpm --filter @app/print-agent build
pnpm --filter @app/print-agent start
```

Con `DRY_RUN=true`, las tirillas se imprimen en la consola en formato legible y confirman `PRINTED` al servidor sin necesitar hardware conectado. En modo real (`DRY_RUN=false`), si una impresora LAN no responde, el agente realiza hasta **3 intentos** automáticos separados por **3 segundos** antes de reportar `FAILED`.

## 4. Arranque automático en segundo plano

### Windows / Linux / Raspberry Pi con PM2
```bash
npm install -g pm2
cd apps/print-agent
pm2 start dist/index.js --name print-agent
pm2 save
pm2 startup
```

### Linux / Raspberry Pi con `systemd`
Crea `/etc/systemd/system/print-agent.service`:

```ini
[Unit]
Description=Bar Tomadero Thermal Print Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=pi
WorkingDirectory=/opt/bar/apps/print-agent
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Luego habilítalo:
```bash
sudo systemctl enable --now print-agent
sudo journalctl -u print-agent -f
```
