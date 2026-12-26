/** Un fallo del despliegue. Su mensaje se puede publicar: nunca lleva credenciales, datos ni lo que escribió otro programa. */
export class ErrorDespliegue extends Error { override name = 'ErrorDespliegue'; }
