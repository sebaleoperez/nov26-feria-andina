---
name: diseno-de-datos
description: Diseño y revisión de modelos de datos (entidades, relaciones, esquemas, tablas, claves, restricciones, índices y migraciones). Usar siempre que se pida modelar datos, crear o cambiar tablas, escribir una migración, definir cómo guardar una funcionalidad nueva, revisar un esquema o resolver datos duplicados o inconsistentes, aunque no se mencione "diseño de datos". No usar para gráficos ni dashboards.
---

# Diseño de datos

Los datos suelen vivir más que el código que los usa, y corregir un mal modelo con datos reales cargados es caro. El objetivo es un modelo que impida guardar estados inválidos, responda las consultas que la aplicación necesita y se pueda cambiar sin cortar el servicio.

Ajustá la profundidad al pedido: agregar una columna no necesita un documento de diseño; un módulo nuevo sí.

## 1. Entender antes de modelar

Leé las instrucciones del proyecto, el esquema actual y las migraciones. Respetá las convenciones existentes (idioma de los nombres, singular o plural, tipo de clave, herramienta de migración) aunque prefieras otras: un esquema mezclado es peor que una convención imperfecta.

Averiguá:

- Qué operaciones y consultas tiene que soportar.
- Qué reglas del negocio nunca se pueden romper.
- Qué volumen se espera y cómo crece.
- Qué se necesita conservar como historial.
- Qué datos son personales o sensibles.

Si falta una respuesta que cambia el modelo, preguntá. Si no lo cambia, asumí algo razonable y dejalo escrito.

## 2. Modelo conceptual

- Listá entidades, relaciones y cardinalidad (1:1, 1:N, N:M), y si cada relación es obligatoria u opcional.
- Una relación N:M con atributos propios (cantidad, precio, fecha) es una entidad; dale nombre del dominio.
- Para cada entidad con estados, definí cuáles existen y qué transiciones son válidas.
- Usá el vocabulario del negocio. Si dos personas llaman distinto a lo mismo, o igual a cosas distintas, aclaralo antes de seguir.

## 3. Modelo lógico

- Normalizá hasta 3FN por defecto: cada hecho se guarda en un solo lugar.
- Desnormalizá solo con un motivo concreto (una consulta medida, un reporte) y definí quién mantiene la copia actualizada.
- Distinguí copia de historial: el precio de un producto en una venta es el valor de ese momento y se guarda en la línea de venta. No es redundancia.
- Clave primaria estable y sin significado de negocio. Los identificadores naturales (DNI, email, SKU) pueden cambiar: ponelos como `UNIQUE`.
- Entero autoincremental por defecto; UUID si los ids se generan fuera de la base o no deben ser adivinables como secuencia. Un id difícil de adivinar no reemplaza el control de acceso.
- Borrado: decidí por entidad entre borrar, archivar o anular. El borrado lógico obliga a filtrar en todas las consultas y a usar índices únicos parciales, así que no lo apliques por costumbre.

## 4. Integridad en la base

La validación en la aplicación mejora los mensajes de error, pero las restricciones en la base son las que valen ante scripts, procesos concurrentes y futuros servicios.

- `NOT NULL` por defecto. Permití nulos solo si la ausencia tiene un significado, y documentalo.
- `UNIQUE` para cada regla de unicidad, incluidas las compuestas.
- Claves foráneas siempre, con `ON DELETE` elegido a propósito. Cuidado con `CASCADE` sobre datos históricos.
- `CHECK` para rangos y coherencia entre columnas. Un `CHECK` acepta `NULL`, así que combinalo con `NOT NULL`.

## 5. Tipos

| Dato | Usar | Evitar |
|---|---|---|
| Dinero | `numeric(p,s)` o entero en la unidad mínima, más la moneda si hay varias | `float`, `real` |
| Instantes | `timestamptz` | `timestamp` sin zona |
| Fechas sin hora | `date` | instante a medianoche |
| Texto | `text`, con `CHECK` si hay límite real | `varchar(255)` por inercia |
| Conjunto cerrado y estable | `enum` o `CHECK` | texto libre |
| Conjunto que cambia o tiene atributos | tabla de referencia | `enum` |
| Estructura variable | `jsonb` | `jsonb` para campos que se filtran, relacionan o validan |

Los nombres de tipos son de PostgreSQL; en otro motor, usá el equivalente.

## 6. Consultas, índices y concurrencia

- Creá índices a partir de consultas concretas. Cada índice cuesta en escritura y espacio.
- PostgreSQL no indexa solo las claves foráneas: agregá el índice si se usan en joins o borrados.
- En índices compuestos, poné primero las columnas filtradas por igualdad y después las de rango u orden.
- Verificá las consultas importantes con `EXPLAIN (ANALYZE, BUFFERS)` sobre datos representativos. `ANALYZE` ejecuta la consulta: no lo uses con escrituras fuera de una transacción que se revierta.
- Para reglas que compiten (stock, cupos, saldos), indicá cómo se garantizan: actualización atómica condicional, `SELECT ... FOR UPDATE`, restricción o aislamiento serializable. Leer y después escribir sin protección permite sobreventa.

## 7. Migraciones

- Cada cambio es una migración versionada. No edites una ya aplicada en un entorno compartido.
- Con datos en producción, separá en pasos: agregar lo nuevo, copiar datos, cambiar el código y recién después eliminar lo viejo. Renombrar o borrar de una vez rompe la versión que todavía está corriendo.
- Cuidá los bloqueos en tablas grandes. En PostgreSQL: `CREATE INDEX CONCURRENTLY` (fuera de una transacción) y restricciones `CHECK` o `FOREIGN KEY` con `NOT VALID` seguidas de `VALIDATE CONSTRAINT`.
- Antes de borrar o transformar datos, explicá qué se pierde y cómo se recupera, y pedí confirmación.

## 8. Datos personales

Guardá solo lo que tiene un uso definido. Indicá quién puede leerlo y cuánto tiempo se conserva. Las contraseñas se guardan como hash con un algoritmo para contraseñas (Argon2id, bcrypt, scrypt).

## Si la base no es relacional

Valen los pasos 1, 2 y 8. Diseñá a partir de los patrones de acceso: qué se lee junto se guarda junto. Definí qué pasa con las copias cuando cambia el original y qué integridad queda a cargo de la aplicación.

## Entrega

Para un diseño nuevo, usá esta estructura. Para un cambio chico, alcanza con la migración y las decisiones relevantes.

1. **Contexto y supuestos**
2. **Diagrama** en Mermaid (`erDiagram`)
3. **Esquema** en SQL o en el formato de migración del proyecto
4. **Decisiones**: qué se eligió, qué alternativa se descartó y por qué
5. **Consultas principales e índices**
6. **Preguntas abiertas y riesgos**

## Revisión final

- ¿Se puede guardar un estado que el negocio considera imposible?
- ¿Algún hecho está en dos lugares que puedan contradecirse?
- ¿Cambiar un dato actual altera registros históricos?
- ¿Qué pasa si dos usuarios hacen la misma operación a la vez?
- ¿Cada consulta principal tiene un camino razonable?
- ¿La migración se puede aplicar con la aplicación funcionando?

Al revisar un esquema existente, ordená los hallazgos por gravedad (pérdida o corrupción de datos primero, estilo al final) y proponé el cambio concreto. No modifiques el esquema si solo se pidió la revisión.
