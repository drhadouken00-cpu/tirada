PRD · Tirada (v1.0) — aplicación de dados para juegos de rol, web y móvil, en español.
(Resumen fiel del PRD entregado por el usuario el 2026-10-01; ver conversación.)

1. Visión: preparar y lanzar dados de distintos juegos/tipos/colores sobre tapete personalizable, 3D, físicas realistas, sonido de impactos, interpretación por reglas. Identidad visual por set con PNG suministrados respetando proporción y transparencia. Tiradas mixtas.

2. Principios: tapete central; cada dado conserva tipo/color/material/imágenes/reglas; RNG, representación visual e interpretación separados; cara visible final == resultado registrado; calidad reducida no altera probabilidades; assets individuales sin deformar; almacenamiento local por defecto; ratón, teclado y táctil.

3. Flujo: seleccionar juego → carga set predeterminado → cambiar/crear set → añadir grupos (tipo, cantidad, color) → parámetros o preset → Lanzar → ruedan y se detienen → resultado agregado, detalle por dado, desglose por color → historial. Ej: 2d6 blancos + 1d20 negro + 2d8 rojos a la vez.

4. UI: barra superior (identidad Tirada, sonido, historial, ajustes); selector de juegos a la izquierda con logos; tapete central 3D; panel de preparación a la derecha (set y grupos); resultado (total/interpretación, caras, desglose por color); editor de sets; historial (buscar, repetir, reproducir). Móvil: tapete y Lanzar prioritarios, preparación en panel inferior desplegable, selector adaptable.

5. Grupos: tipo d4,d6,d8,d10,d12,d20,Fate; cantidad; color/variante; set visual y material; función mecánica del color. Añadir/editar/eliminar. Máximo total configurable (prototipo 20). Presets: 1d20, ventaja, desventaja, 4dF, reservas por juego.

6. 3D real por tipo. Configurable fuerza, ángulo, fricción, rebote, torque. Iluminación/sombras/materiales legibles. Cada cara un valor; sin repetidos en numéricos estándar; numeración/orientación coherente. Fate: 2 «+», 2 «0», 2 «−». Símbolos pueden repetirse si el set lo requiere. d10 valores 1–10. Ninguna cara usa una lámina completa de números como textura. 60 FPS con 10 dados en escritorio; calidad reducida en dispositivos limitados.

7. Editor de caras: PNG por cara, máx 10 MB; validar formato, dimensiones, transparencia con advertencias. Por cara: valor, imagen, escala/posición, rotación/orientación, clasificación (normal, éxito, pifia, crítico), efecto adicional. Vista previa sobre geometría real. Logo del juego y textura de material separados de las caras.

8. Juegos/sets (reglas no definidas quedan configurables y pendientes, sin inventar):
- Dungeons & Dragons: d4–d20, números y logo suministrados; presets y ventaja/desventaja. PNG individuales de dígitos; el 0 ajustado a altura coherente manteniendo proporción; 10, 11, 20 compuestos con esos dígitos.
- Fate condensado: blancos y negros con símbolos contrastados; dF con 2+,2 0,2−; preset 4dF y suma neta; ambos colores contribuyen igual.
- Blanco y negro: variantes monocromas; cantidad por color y desglose; significado configurable.
- Vampiro 20 aniversario: d10 con números rojos 1–10 y mármol verde suministrados; 10 PNG = valores 1–10 (archivo del 10 completo); mármol verde = cuerpo; logo en selector; efecto del 1 por reglas.
- Vampiro 5ª: d10 blancos y rojos, símbolos negros; 8 y 9 éxito, 10 crítico, 1 calavera; reglas agregadas configurables.
- Hombre Lobo · La Caza: d10 blancos y negros; símbolos rojos en negros; éxito en 8,9,10; logos suministrados.
- Wraith · Ruido: verdes con símbolos blancos + un negro marmolado vetas blancas símbolos rojos; mapeo pendiente.
- Veritas: azules símbolos blancos, rojos símbolos negros; caras especiales según reglas internas.
- Wyrd: d10 blancos, negros, rojos, azules, violetas; logos en 1 y 10; interpretación por color y símbolo.

9. Motor de reglas: suma numérica, suma Fate, umbral de éxito, pifias, críticos y combinaciones, cancelaciones/efectos, reglas por color. Explicar cómo se obtuvo. Reglas entre colores: total sobre la tirada completa; desglose sin subtotales engañosos.

10. Personalización: crear/editar/duplicar/eliminar sets, asignar a juego, predeterminado. Set guarda composición, materiales, colores, imágenes por cara, reglas. Obligatorio: set «Mis Dados» 3d10 rojos persiste tras cerrar. Tapete: textura, color, escala, presets temáticos, guardado.

11. Sonido opcional con volumen, sincronizado con impactos, paquetes alternativos, preferencia recordada.

12. Historial: últimas 50 (límite configurable); fecha, juego, set, composición, parámetros, resultados, interpretación. Búsqueda. «Repetir configuración» (nuevo resultado) vs «Reproducir resultado» (mismos valores, sin resortear; no reconstruye trayectoria).

13. Accesibilidad: etiquetas, teclado, foco visible, contraste, táctil cómodo; lector de pantalla anuncia total y detalle; colores con nombres; movimiento reducido. Privacidad: todo local, sync opcional.

14. Aceptación: 6 PNG en d6 orientados; d20 con 1–20 una vez; cero D&D coherente sin deformar; tipos distintos en una tirada; 5 colores con desglose; 4dF blancos/negros suma neta; símbolos 8/9/10 respetan reglas; V20 muestra logo, números y mármol; «Mis Dados» persiste; repetir genera nuevos; reproducir recupera sin sortear; calidad reducida sin alterar probabilidades; lector de pantalla anuncia total, interpretación e individuales.
