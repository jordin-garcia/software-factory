# Calidad

Cada PR pasa estos checks obligatorios. Están en `.github/workflows/` y no se pueden saltar.

| Check | Qué comprueba | En local |
|---|---|---|
| `tipos` | El compilador de TypeScript no da errores | `npm run tipos` |
| `lint` | ESLint y las reglas de arquitectura | `npm run lint` y `npm run arquitectura` |
| `tests` | Los tests unitarios pasan y cubren al menos el 80 % de las líneas cambiadas en el PR | `npm run cobertura` |
| `e2e` | Las pruebas de extremo a extremo pasan contra la compilación, con una base en memoria | `npm run e2e` |
| `estatico` | Semgrep no encuentra patrones inseguros y OSV-Scanner no encuentra dependencias con vulnerabilidades conocidas | — |
| `secretos` | Gitleaks no encuentra credenciales en el historial | — |
| `migraciones` | Las migraciones cumplen las [reglas](arquitectura.md#migraciones) y ni Squawk ni las reglas propias encuentran operaciones peligrosas | — |
| `vista-previa` | El PR se despliega con su propia base de pruebas, `/salud` responde y las pruebas de extremo a extremo pasan contra ese despliegue | — |

La dirección de la vista previa sale en el PR. Es pública y solo tiene datos de prueba. Al cerrar el PR se borra con su base. En el PR de un fork, que no recibe las credenciales, `vista-previa` queda en rojo.

Además, la factory añade dos checks propios: `factory/clasificador` (riesgo y tamaño del diff) y `factory/aprobacion` (la puerta de aprobación).

## Excepciones de `migraciones`

Las escribe una persona, en `.github/despliegue/excepciones.json`. Cada una vale para una migración y una regla, y lleva su motivo. La regla es la que nombra el check: una de Squawk o una de las propias, `borra-datos`, `bloque-opaco` y `cambia-permisos`.

```json
[{ "migracion": "0007_quitar_total.sql", "regla": "ban-drop-column", "motivo": "El código dejó de usarla en la 0006" }]
```

No hay excepción para cambiar una migración publicada, para la numeración, para los comentarios `squawk-` ni para estas reglas: `syntax-error`, `sql-sin-cerrar`, `transaction-nesting`, `fuera-de-transaccion`, `ban-concurrent-index-creation-in-transaction` y `toca-registro`.

## Qué es un buen test

- Prueba un comportamiento, no la implementación.
- Falla si se rompe ese comportamiento. Si no puedes imaginar el cambio que lo haría fallar, no prueba nada.
- No depende del orden ni de la hora.
- Si toca datos, usa la base de pruebas y no una conexión falsa.
