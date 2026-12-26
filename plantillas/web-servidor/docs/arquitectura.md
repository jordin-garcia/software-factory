# Arquitectura

Las reglas de importación de este documento las impone `.dependency-cruiser.cjs` y se comprueban con `npm run arquitectura`.

## Capas

| Carpeta | Contiene | Puede importar |
|---|---|---|
| `src/logica/` | Funciones puras: cálculos, validaciones, transformaciones de datos. Las comparten la interfaz y el servidor | Solo otros módulos de `src/logica/` |
| `src/datos/` | Las consultas a la base. Es el único lugar con SQL | `src/logica/` y otros módulos de `src/datos/` |
| `src/servidor/` | Las rutas de la API y `/salud` | `src/datos/`, `src/logica/` y otros módulos de `src/servidor/` |
| `src/componentes/` | Componentes de React | `src/logica/` y otros componentes |
| `src/App.tsx` | La composición de la página | Componentes y `src/logica/` |
| `src/main.tsx` | El punto de entrada de la interfaz: monta `App` en `#raiz` | `App` |
| `pruebas/` | La base en memoria de los tests y el servidor local de las pruebas de extremo a extremo | Cualquier capa |
| `migraciones/` | Los cambios del esquema, en SQL | — |

Las carpetas se crean cuando hacen falta.

## Reglas

- **Sin ciclos.** Ningún módulo depende de sí mismo a través de otros.
- **La lógica no conoce ninguna otra capa.** Tampoco React. Así se prueba sin navegador ni base.
- **La interfaz no importa el servidor ni los datos.** Pide lo que necesita con `fetch` a `/api/`.
- **Solo el servidor importa los datos.**
- **Nadie importa el punto de entrada.**
- **El código de producción no importa tests ni `pruebas/`.**
- **Toda importación se resuelve.**

## Servidor

- Cada ruta es una función en `src/servidor/` y se registra en `RUTAS`, en `src/servidor/rutas.ts`, con su método y su dirección: `'GET /api/visitas'`. Todas empiezan por `/api/`: el resto de direcciones, salvo `/salud`, son de la interfaz.
- Una ruta recibe la `Request` y la conexión y devuelve una `Response` en JSON. Valida lo que llega de fuera. Si lanza, quien llama recibe un 500 sin detalles.
- El servidor corre en Cloudflare Workers: no puede importar módulos de Node, y `npm run build` falla si lo hace. Cada petición tiene 10 ms de CPU; esperar a la base no cuenta.
- `/salud` responde 200 con el commit desplegado, o 503 si la base no contesta. El despliegue depende de ella: no se cambia.

## Datos

- Todo el SQL va en `src/datos/`. Cada función recibe la conexión como primer parámetro, de tipo `Consultar`.
- Los valores van siempre como parámetros: `consultar('select total from visitas where dia = $1', [dia])`. Nunca se une texto para formar SQL.
- La aplicación se conecta con el usuario `aplicacion`, que lee y escribe datos, pero no puede cambiar el esquema. Eso solo lo hacen las migraciones.

## Migraciones

- Una migración nueva es un archivo nuevo en `migraciones/`, con el número siguiente y sin huecos: `0001_nombre.sql`, `0002_otro_nombre.sql`. El nombre lleva minúsculas, números y guiones bajos.
- Una migración publicada, que ya está en `main`, nunca se edita, renombra ni borra. Para corregirla se añade otra.
- **Debe funcionar también con la versión anterior del código**: se aplica antes de desplegar la nueva, y permite volver atrás sin tocar la base. Por eso no borra ni renombra tablas o columnas, y una columna nueva es opcional o tiene un valor por defecto.
- No puede llevar `begin` ni `commit`: cada migración ya va en su propia transacción.
- No puede llevar comentarios de Squawk, como `-- squawk-ignore`. Si una regla estorba, dilo en el resumen: las excepciones las escribe una persona.

## Tests

- Los tests unitarios van junto al archivo que prueban: `x.ts` y `x.test.ts`.
- Los de `src/servidor/` y `src/datos/` usan `crearBaseDePruebas`, de `pruebas/base.ts`: una base en memoria con las migraciones reales y los permisos de la aplicación. Se cierra al terminar.
- Las pruebas de extremo a extremo van en `e2e/` y corren contra la compilación local (`npm run e2e`). Con la variable `URL_BASE` corren contra esa dirección, por ejemplo una vista previa, y no arrancan nada.
