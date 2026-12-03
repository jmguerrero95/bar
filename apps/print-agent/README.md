# Agente Local de Impresión Térmica (`@app/print-agent`)

Puente liviano en Node.js que se ejecuta en el PC de caja del bar y conecta la nube con impresoras térmicas ESC/POS locales (red LAN TCP puerto 9100), sin depender de drivers gráficos del navegador.

## Configuración

1. En la app web ve a **Ajustes -> Impresoras -> Generar token de agente** para la sede actual.
2. Crea un archivo `.env` dentro de `apps/print-agent/`:

```env
API_URL=https://tu-dominio.com
BRANCH_ID=br_...
AGENT_TOKEN=token_generado_aqui
DRY_RUN=false
```

3. Compila e inicia:

```bash
pnpm --filter @app/print-agent build
pnpm --filter @app/print-agent start
```

Con `DRY_RUN=true`, las tirillas se imprimen en la consola del agente en formato legible y responden `PRINTED` al servidor sin necesitar hardware conectado.
