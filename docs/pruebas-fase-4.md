# Pruebas de la fase 4: la plantilla con servidor

Tarea 9 del [plan](superpowers/plans/2026-12-25-web-con-servidor.md), en curso. Se prueba en [`prueba-servidor`](https://github.com/jordin-garcia/prueba-servidor), creado con `nuevo-proyecto`. Las horas son UTC, del 2026-12-27.

## Crear y desplegar

La persona operadora autorizó crear los recursos. Los Workers y los proyectos de Neon los creó un agente con los conectores de la cuenta; el usuario `aplicacion` también, sin contraseña. Las credenciales las creó y guardó ella.

| Hora | Qué pasó | Run |
|---|---|---|
| 01:55 | `nuevo-proyecto` crea el repositorio. GitHub admite crear los entornos con el repositorio aún vacío | [run](https://github.com/jordin-garcia/software-factory/actions/runs/52040871723) |
| 01:55 | El primer `desplegar` compila y falla con «Faltan estas variables o secretos: CLOUDFLARE_API_TOKEN, BASE_MIGRACION_URL» | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52040922781) |
| 02:41 | Con los secretos en la lista, mismo fallo: llegaban vacíos | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52045817014) |
| 02:57 | Guardados desde la web, conecta con la base y publica, pero `/salud` contesta 503. No vuelve atrás, porque la versión anterior no la publicó la factory | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52047341411) |
| 03:04 | Con `BASE_URL` guardado en el panel de Cloudflare, `/salud` pasa 30 segundos seguidos contestando 200 con el commit de `main` | [run](https://github.com/jordin-garcia/prueba-servidor/actions/runs/52048092958) |

## PR de prueba

| PR | Qué lleva | Resultado |
|---|---|---|
| [#2](https://github.com/jordin-garcia/prueba-servidor/pull/2) | Una migración y una ruta que escribe y lee | Todos los checks de `ci` y `vista-previa` en verde. La nota quedó en la base `pr-2` y producción no cambió |
| [#3](https://github.com/jordin-garcia/prueba-servidor/pull/3) | `drop column` | `migraciones` en rojo por `ban-drop-column` |
| [#4](https://github.com/jordin-garcia/prueba-servidor/pull/4) | Lo mismo con `-- squawk-ignore` | `migraciones` en rojo por el comentario |
| [#5](https://github.com/jordin-garcia/prueba-servidor/pull/5) | Código que no compila | `vista-previa` en rojo, sin publicar nada |

Se cerraron sin fusionar. La limpieza borró las tres vistas previas y sus tres ramas de Neon.

En los registros de los despliegues, las vistas previas y los rechazos de `migraciones` no hay credenciales ni direcciones de base.

## Lo que se encontró

- **Los secretos pegados en una ventana de `cmd` de Windows se guardaron sin valor.** `gh` no avisó y salían en la lista. Los de GitHub se arreglaron desde la web y `BASE_URL`, pegado en Wrangler, desde el panel de Cloudflare. La guía ya lo dice.
- **Una ruta en su propio archivo formaba un ciclo de importaciones**, porque el tipo `Ruta` estaba en `rutas.ts`. Ahora está en `ruta.ts`.
- **La versión que crea un cambio de secreto con Wrangler no lleva mensaje**, como suponía la guía.

## Pendiente

- La vuelta atrás automática, con el [PR #6](https://github.com/jordin-garcia/prueba-servidor/pull/6).
- `revertir`.
- `ci` y `desplegar` de `panel` y `proyecto-prueba` tras actualizar su despachador.
