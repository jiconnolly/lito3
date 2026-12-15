---
name: map3d
description: Genera un modelo 3D (archivo GLB) de una zona real del mundo, con los edificios, las calles y el relieve de OpenStreetMap, usando el código de map3d (cartesiancs/map3d). Usar cuando el usuario pida un modelo 3D, una maqueta o un GLB de un barrio, un predio, una cancha, una sede o cualquier lugar con coordenadas o dirección, por ejemplo para renders, presentaciones o el proyecto de instalaciones de un club.
---

# map3d: modelo 3D de una zona real

`map3d-glb.mjs`, en esta misma carpeta, levanta el código de map3d (checkout en `repo/`), lo abre en un
Chromium sin pantalla y llama a su exportación `exportAreaGLB`. Los datos no salen del CDN de map3d (solo
atiende a su web oficial), sino de la API oficial de OpenStreetMap (`api.openstreetmap.org`). El relieve sale
de los datos abiertos de elevación de AWS (`s3.amazonaws.com/elevation-tiles-prod`).

## Uso

```bash
cd ~/.claude/skills/map3d
node map3d-glb.mjs --repo repo --lat <lat> --lng <lng> --radio 300 --terreno --salida <ruta>.glb
```

- `--radio`: metros del centro a cada borde (cuadrado de 2×radio de lado). Máximo 1000: la API de
  OpenStreetMap no entrega más en una consulta, y en zonas muy densas puede rechazar incluso menos
  (error 400 por más de 50.000 nodos): bajar el radio.
- `--terreno`: apoya edificios y calles sobre el relieve. Sin él, todo queda en un plano.
- `--sin-calles`: solo edificios.
- Imprime un JSON con la cantidad de edificios y calles y el tamaño del archivo.

## Antes de correrlo

- Las coordenadas tienen que ser del lugar exacto. Si el usuario da una dirección, confirmarlas con él
  (en este entorno no hay servicio de geocodificación permitido); no inventarlas.
- La API de OpenStreetMap es un servicio comunitario: una consulta por modelo, sin bucles ni barridos
  de zonas.

## Al entregar

- Guardar el GLB donde el usuario lo pueda abrir (la carpeta de trabajo o el repo que corresponda) y decir
  cuántos edificios trae.
- Avisar que la cantidad de edificios depende de lo que esté cargado en OpenStreetMap: en muchos barrios
  de Montevideo y Asunción hay pocos edificios mapeados y las alturas faltan (map3d usa una altura por
  defecto). El modelo es una base para renders, no un relevamiento.
- Datos © colaboradores de OpenStreetMap (ODbL): si el modelo se publica, citar la fuente.
