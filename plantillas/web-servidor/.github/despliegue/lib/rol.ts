// El usuario `aplicacion`: lee y escribe datos, pero no cambia el esquema.
// Lo ejecuta también `node` sin compilar: solo sintaxis de tipos que se pueda borrar.

/**
 * El SQL que crea el usuario `aplicacion` y le da permiso sobre lo que se cree después en `public`. Se puede repetir. Lo tiene que ejecutar
 * el mismo usuario que migra: los permisos por defecto solo valen para lo que cree quien los da.
 * Con `null` no pone contraseña ni quita la que haya.
 */
export function sentenciasRol(clave: string | null): string {
  // La clave va dentro del SQL porque `alter role` no admite parámetros.
  if (clave !== null && !/^[0-9a-f]{64}$/.test(clave)) {
    throw new Error('La clave del usuario aplicacion debe tener 64 caracteres hexadecimales en minúscula');
  }
  return `do $$ begin
  if not exists (select from pg_roles where rolname = 'aplicacion') then create role aplicacion login; end if;
end $$;
${clave === null ? '' : `alter role aplicacion password '${clave}';\n`}grant usage on schema public to aplicacion;
alter default privileges in schema public grant select, insert, update, delete on tables to aplicacion;
alter default privileges in schema public grant usage, select on sequences to aplicacion;
`;
}
