# Argo CD — GitHub Webhook Relay

Servicio HTTP que recibe webhooks de GitHub (directo o vía proxy tipo smee.io), valida la firma HMAC, aplica filtros opcionales y reenvía el **mismo cuerpo y cabeceras** al endpoint interno de Argo CD. Así Argo CD puede verificar `X-Hub-Signature-256` sin exponer el servidor al exterior.

## Flujo

```text
GitHub ──► Smee / Ingress ──► webhook-relay ──► https://argocd-server.../api/webhook
                (público)         (ClusterIP)              (solo cluster)
```

El relay no reinterpreta el JSON para la firma: el body llega como **buffer** y se reenvía sin modificar.

## Estructura del repositorio

```text
webhook-relay/
├── Dockerfile
├── package.json
├── README.md
├── scripts/
│   └── smoke-curl.sh          # prueba manual tipo GitHub (HMAC)
├── src/                       # aplicación Node
└── k8s/                       # manifiestos Kubernetes
    ├── webhook-deployment.example.yaml   # plantilla: imagen y env de referencia
    ├── webhook-relay-secret.example.yaml # plantilla: solo placeholder del secret
    ├── webhook-deployment.yaml           # tu copia con imagen/tag real (no commitear si es privado)
    └── webhook-relay-secret.yaml         # secret real (no commitear)
```

Los archivos **`k8s/webhook-deployment.yaml`** y **`k8s/webhook-relay-secret.yaml`** están listados en `.gitignore`: parten como copia de los `.example.yaml`, los ajustas en local y `kubectl apply` sin subir secretos ni registry privado al remoto. Si prefieres versionar tu Deployment concreto, quítalos del `.gitignore` o usa otro directorio.

## Rutas HTTP


| Método | Ruta                   | Descripción                                             |
| ------ | ---------------------- | ------------------------------------------------------- |
| `GET`  | `/health`              | Liveness/readiness (JSON `{"ok":true}`).                |
| `POST` | `/hooks/argocd-push`   | Compatible con la URL del hook `adnanh/webhook` + Smee. |
| `POST` | `/webhook/argocd-push` | Alias.                                                  |
| `POST` | `/webhook/github`      | Alias genérico.                                         |


La URL que configures en GitHub o en Smee debe coincidir con una de las rutas `POST` anteriores.

## Variables de entorno


| Variable                 | Obligatoria  | Default                                                      | Descripción                                                                                                                                                                |
| ------------------------ | ------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GITHUB_SECRET`          | Sí (en prod) | —                                                            | Mismo valor que el **secret del webhook en GitHub** y el configurado en Argo CD para ese repo/proyecto. Texto en claro; no guardar la cadena base64 del secret como valor. |
| `ARGOCD_WEBHOOK_URL`     | No           | `https://argocd-server.argocd.svc.cluster.local/api/webhook` | URL del API webhook de Argo CD dentro del cluster.                                                                                                                         |
| `ARGOCD_TLS_SKIP_VERIFY` | No           | `false`                                                      | Si es `true`, no valida el certificado TLS al llamar a Argo CD (equivalente a `curl -k`). Útil con certificados internos o autofirmados.                                   |
| `PORT`                   | No           | `3000`                                                       | Puerto de escucha.                                                                                                                                                         |
| `LOG_LEVEL`              | No           | `info`                                                       | Nivel Pino (`trace` … `fatal`).                                                                                                                                            |
| `LOG_PRETTY`             | No           | —                                                            | Con `true` y `NODE_ENV=development` usa `pino-pretty` (solo desarrollo; requiere `devDependencies`).                                                                       |
| `ALLOWED_EVENTS`         | No           | (todas)                                                      | Lista separada por comas, p. ej. `push,pull_request`.                                                                                                                      |
| `ALLOWED_BRANCHES`       | No           | (todas)                                                      | Ramas permitidas, p. ej. `main,master,develop`.                                                                                                                            |
| `ALLOWED_REPOS`          | No           | (todos)                                                      | `owner/repo`, p. ej. `mi-org/mi-gitops`.                                                                                                                                   |
| `PATH_PREFIX`            | No           | —                                                            | En eventos `push`, exige que algún fichero tocado esté bajo este prefijo.                                                                                                  |
| `RETRY_COUNT`            | No           | `2`                                                          | Reintentos tras fallo de red al hablar con Argo CD.                                                                                                                        |
| `RETRY_DELAY_MS`         | No           | `500`                                                        | Base de espera entre reintentos (ms), multiplicada por el índice del intento.                                                                                              |


## Secret compartido (GitHub ↔ relay ↔ Argo CD)

Debe ser **exactamente el mismo string** en:

1. GitHub → *Settings → Webhooks → Secret*
2. Kubernetes → Secret referenciado por `GITHUB_SECRET`
3. Argo CD → secret del webhook del repositorio / `AppProject` / aplicación según tu configuración

Si en Kubernetes guardas por error el **base64 del secret** como texto (una cadena terminada en `=` que al decodificar es la contraseña real), el HMAC no coincidirá: guarda la **frase en claro** en `stringData.GITHUB_SECRET`.

## Arquitectura del código

Módulos con responsabilidad única y composición en `build-app.js`:

- `config.js` — lectura de entorno.  
- `logger.js` — instancia Pino (JSON en prod; pretty opcional en dev).  
- `github-signature.js` — HMAC SHA-256 estilo GitHub.  
- `webhook-filters.js` — reglas de filtrado encadenadas.  
- `argocd-forwarder.js` — cliente HTTP (Undici) hacia Argo CD.  
- `github-webhook-handler.js` — orquestación del request.  
- `server.js` — arranque.

## Desarrollo local

```bash
npm install
export GITHUB_SECRET='mismo-que-github'
npm run dev
```

`npm run dev` activa `LOG_PRETTY=true` y `NODE_ENV=development` para logs legibles (`pino-pretty` es *devDependency* y no entra en la imagen de producción).

Prueba rápida (ajusta URL y secret):

```bash
./scripts/smoke-curl.sh 'http://127.0.0.1:3000/hooks/argocd-push'
```

## Imagen Docker

```bash
docker build -t TU_USUARIO/argocd-webhook-relay:TAG .
docker push TU_USUARIO/argocd-webhook-relay:TAG
```

En la imagen conviene `NODE_ENV=production` (el `Dockerfile` del repo lo define) para no intentar cargar `pino-pretty`.

## Kubernetes (`k8s/`)

Manifiestos viven en **`webhook-relay/k8s/`** y asumen namespace **`argocd`** (cámbialo si tu Argo CD está en otro NS).

### Archivos

| Archivo | Uso |
|--------|-----|
| `webhook-relay-secret.example.yaml` | Plantilla. Copia a `webhook-relay-secret.yaml` y sustituye `your-github-secret` por el **mismo texto en claro** que en GitHub y Argo CD. |
| `webhook-deployment.example.yaml` | Plantilla. Copia a `webhook-deployment.yaml` y pon tu imagen (`image: usuario/argocd-webhook-relay:tag`), `imagePullPolicy`, y opcionalmente env extra (`ALLOWED_BRANCHES`, etc.). |

Incluye **Deployment + Service** en un solo manifiesto: el Service es **ClusterIP**, puerto **80** → contenedor **3000**. DNS interno típico: `http://webhook-relay.argocd.svc.cluster.local`.

### Despliegue

Desde el directorio `webhook-relay` (o con rutas absolutas):

```bash
cp k8s/webhook-relay-secret.example.yaml k8s/webhook-relay-secret.yaml
cp k8s/webhook-deployment.example.yaml k8s/webhook-deployment.yaml
# edita ambos archivos (secret en claro, imagen, opciones)

kubectl apply -f k8s/webhook-relay-secret.yaml
kubectl apply -f k8s/webhook-deployment.yaml
```

Orden recomendado: primero el **Secret** (`webhook-relay-secrets`), luego el **Deployment** (referencia `secretKeyRef` con ese nombre).

Comprueba:

```bash
kubectl get pods,svc -n argocd -l app=webhook-relay
kubectl logs -n argocd -l app=webhook-relay -f
```

Tras publicar una **nueva imagen** (mismo tag con digest distinto o tag nuevo), actualiza `image:` y:

```bash
kubectl apply -f k8s/webhook-deployment.yaml
kubectl rollout status deployment/webhook-relay -n argocd
```

### Exponer el webhook (Smee / Ingress)

- **Smee u otro túnel:** el cliente debe apuntar al Service/puerto interno y path correcto, p. ej. `http://webhook-relay.argocd.svc.cluster.local/hooks/argocd-push`.  
- **Ingress:** reglas HTTP(S) hacia el Service `webhook-relay` puerto **80**, path acorde a la URL pública (misma ruta `POST` que en GitHub).

Asegura que el proxy reenvíe **`X-Hub-Signature-256`**, **`X-GitHub-Event`** y el body sin reescribir el JSON.

## Comportamiento de eventos

- **`ping`** (al crear/editar el webhook en GitHub): responde `200` con `{"ok":true,"ping":true}` sin llamar a Argo CD.  
- **Otros eventos:** tras pasar HMAC y filtros, se hace `POST` a Argo CD con las cabeceras relevantes (`X-GitHub-Event`, `X-Hub-Signature-256`, `X-GitHub-Delivery`, etc.).

## Resolución de problemas


| Síntoma                            | Causa habitual                                                                                                  |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `401` + `missing_signature_header` | Proxy/Smee/Ingress no reenvía `X-Hub-Signature-256`.                                                            |
| `401` + `invalid_signature`        | `GITHUB_SECRET` distinto al de GitHub, o body alterado; o secret en K8s mal copiado (p. ej. base64 como texto). |
| `404` en `POST`                    | URL incorrecta; usar una de las tres rutas `POST` documentadas.                                                 |
| `502` + `self-signed certificate`  | TLS de Argo CD no confiable para Node; poner `ARGOCD_TLS_SKIP_VERIFY=true` o montar el CA y confiar en él.      |
| `202` + `filtered`                 | Filtros `ALLOWED_*` / `PATH_PREFIX`; revisar payload y reglas.                                                  |


## Licencia y versión

Proyecto de uso publico.