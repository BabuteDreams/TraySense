# Cambios propuestos para TraySense

Este documento describe los cambios de esta rama respecto a `main` del fork. La pull request se dirige al fork de BabuteDreams para revisión.

## Indicadores de Claude y ChatGPT

- Añade a la barra indicadores de consumo para las ventanas de sesión y semanal, con iconos, colores y paneles que muestran el estado y los tiempos de reinicio cuando están disponibles.
- El componente `AiUsage` consulta las instalaciones locales de Claude Code y Codex y utiliza sus sesiones existentes; también puede leer el archivo local de estado de Claude. No incluye credenciales en el repositorio. Sus datos y errores se intercambian mediante un archivo local.
- Cada indicador puede activarse o desactivarse desde el menú. La disponibilidad depende de las herramientas, sus sesiones y sus respuestas en cada equipo. Los componentes auxiliares no se ejecutan con TraySense elevado.
- Añade `diagnostico-ia.cmd` para ayudar a investigar incidencias de integración.

## Baterías Bluetooth

- Detecta dispositivos Bluetooth conectados cuando Windows ofrece un porcentaje de batería y muestra hasta cuatro en la barra, después de ChatGPT, con iconos y colores según la carga.
- Permite ocultar o mostrar cada dispositivo de forma independiente y conserva esa preferencia mediante un identificador derivado del dispositivo.
- Los protocolos propietarios de receptores de 2,4 GHz y el acceso GATT alternativo no están implementados; un periférico puede no aparecer y Windows puede proporcionar un valor anterior.
- La detección y presentación toman como referencia BT-Device-Battery-Info y taskbar-battery-widget, citados en el README.

## Distribución y compilación

- Incluye el código fuente de ambos componentes auxiliares y los incorpora como recursos durante la compilación, para distribuir un único ejecutable. En ejecución se extraen a un directorio temporal y se lanzan como procesos separados; se limpian durante el cierre normal.
- Actualiza los scripts para compilar los auxiliares autocontenidos con el SDK de .NET 10 y después enlazarlos con la aplicación nativa. El tamaño del ejecutable aumenta considerablemente. La compilación de CI instala .NET 10 y MinGW.
- No añade al repositorio ejecutables compilados. Los módulos PawnIO que ya existían en el repositorio base no se modifican.
- Mantiene los cambios locales de iconos y ajustes de compilación MSVC incluidos en esta propuesta.

## Comprobaciones y límites

- Compilación y prueba de la versión de archivo único en Windows: se inició desde una carpeta que solo contenía el ejecutable; ambos auxiliares arrancaron y se recibieron lecturas de MX Master 3 y MX Keys Mini.
- La compilación Linux/CI y la compatibilidad con otros modelos y sistemas no se han verificado localmente. El acceso a temperaturas de CPU sigue teniendo las limitaciones del código existente; no se incluye aquí una corrección de sensores.
- Los indicadores de IA y baterías no están disponibles mientras la aplicación se ejecuta como administrador; la lectura de CPU mediante PawnIO puede necesitar elevación.
