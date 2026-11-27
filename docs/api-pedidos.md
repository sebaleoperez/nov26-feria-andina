# Propuesta de modelo de datos para pedidos

## 1. Contexto y supuestos

El repositorio todavía no contiene el backend, migraciones ni un esquema de base de datos. Este documento propone el modelo inicial para PostgreSQL del MVP, usando nombres de dominio en español.

Supuestos:

- Una cuenta tiene uno de dos roles: `cooperativa` o `comprador`. Una cooperativa puede tener más de una cuenta de acceso; las cuentas de compradores no pertenecen a una cooperativa.
- Un pedido del comprador puede incluir productos de varias cooperativas. Se representa con un pedido general y un subpedido independiente por cooperativa.
- Cada subpedido comienza en estado `recibido`; cada cooperativa gestiona y entrega su propio subpedido. Solo se consideran ventas las líneas de subpedidos `entregados`.
- La moneda del MVP es ARS. Se persiste el precio como `numeric`, no como `float`.
- Cada línea conserva el precio unitario pactado al confirmar. Los subtotales y totales se calculan a partir de ese precio y la cantidad; no se guarda un total redundante.
- Un producto vendido puede borrarse del catálogo. La línea conserva su identificador histórico, nombre y precio, sin depender de que el producto siga existiendo.
- El stock representa unidades disponibles y se descuenta al confirmar el pedido.
- Los reportes mensuales usan la zona horaria `America/Argentina/Buenos_Aires`.
- Los identificadores son enteros autogenerados. Si en el futuro se deben generar fuera de PostgreSQL o no conviene exponer secuencias, se puede evaluar UUID; la autorización nunca debe depender de que el ID sea difícil de adivinar.

## 2. Diagrama

```mermaid
erDiagram
    COOPERATIVAS ||--o{ USUARIOS : "tiene cuentas"
    COOPERATIVAS ||--o{ PRODUCTOS : publica
    USUARIOS ||--o{ PEDIDOS : realiza
    PEDIDOS ||--|{ PEDIDOS_COOPERATIVA : agrupa
    COOPERATIVAS ||--o{ PEDIDOS_COOPERATIVA : recibe
    PEDIDOS_COOPERATIVA ||--|{ LINEAS_PEDIDO : contiene
    PRODUCTOS o{--o| LINEAS_PEDIDO : "referencia actual opcional"

    COOPERATIVAS {
        int id PK
        text nombre
        timestamptz creado_en
    }
    USUARIOS {
        int id PK
        int cooperativa_id FK
        text email UK
        text contrasena_hash
        text rol
        timestamptz creado_en
    }
    PRODUCTOS {
        int id PK
        int cooperativa_id FK
        text nombre
        text descripcion
        numeric precio
        int stock
        boolean activo
        timestamptz creado_en
        timestamptz actualizado_en
    }
    PEDIDOS {
        int id PK
        int comprador_id FK
        timestamptz creado_en
    }
    PEDIDOS_COOPERATIVA {
        int id PK
        int pedido_id FK
        int cooperativa_id FK
        text estado
        timestamptz creado_en
        timestamptz entregado_en
    }
    LINEAS_PEDIDO {
        int pedido_cooperativa_id PK, FK
        int producto_id_historico PK
        int producto_catalogo_id FK
        text producto_nombre
        int cantidad
        numeric precio_unitario
    }
```

Cardinalidades: una cooperativa puede tener cero o muchas cuentas, productos y subpedidos; cada cuenta cooperativa y cada producto pertenecen a una cooperativa. Un comprador puede realizar muchos pedidos. Cada pedido contiene uno o más subpedidos, uno por cooperativa, y cada subpedido tiene una o más líneas. Una línea conserva la identidad histórica del producto y puede tener una referencia opcional al producto actual del catálogo.

## 3. Esquema propuesto

```sql
CREATE TABLE cooperativas (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre text NOT NULL CHECK (length(btrim(nombre)) > 0),
    creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE usuarios (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cooperativa_id integer REFERENCES cooperativas(id) ON DELETE RESTRICT,
    email text NOT NULL CHECK (length(btrim(email)) > 0),
    contrasena_hash text NOT NULL,
    rol text NOT NULL CHECK (rol IN ('cooperativa', 'comprador')),
    creado_en timestamptz NOT NULL DEFAULT now(),
    CHECK (
        (rol = 'cooperativa' AND cooperativa_id IS NOT NULL)
        OR (rol = 'comprador' AND cooperativa_id IS NULL)
    )
);

CREATE UNIQUE INDEX usuarios_email_unico
    ON usuarios (lower(email));

CREATE TABLE productos (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cooperativa_id integer NOT NULL
        REFERENCES cooperativas(id) ON DELETE RESTRICT,
    nombre text NOT NULL CHECK (length(btrim(nombre)) > 0),
    descripcion text NOT NULL DEFAULT '',
    precio numeric(12, 2) NOT NULL CHECK (precio >= 0),
    stock integer NOT NULL CHECK (stock >= 0),
    activo boolean NOT NULL DEFAULT true,
    creado_en timestamptz NOT NULL DEFAULT now(),
    actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pedidos (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comprador_id integer NOT NULL
        REFERENCES usuarios(id) ON DELETE RESTRICT,
    creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pedidos_cooperativa (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pedido_id integer NOT NULL
        REFERENCES pedidos(id) ON DELETE RESTRICT,
    cooperativa_id integer NOT NULL
        REFERENCES cooperativas(id) ON DELETE RESTRICT,
    estado text NOT NULL DEFAULT 'recibido'
        CHECK (estado IN ('recibido', 'preparado', 'entregado')),
    creado_en timestamptz NOT NULL DEFAULT now(),
    entregado_en timestamptz,
    CHECK ((estado = 'entregado') = (entregado_en IS NOT NULL)),
    UNIQUE (pedido_id, cooperativa_id)
);

CREATE TABLE lineas_pedido (
    pedido_cooperativa_id integer NOT NULL
        REFERENCES pedidos_cooperativa(id) ON DELETE RESTRICT,
    producto_id_historico integer NOT NULL,
    producto_catalogo_id integer
        REFERENCES productos(id) ON DELETE SET NULL,
    producto_nombre text NOT NULL CHECK (length(btrim(producto_nombre)) > 0),
    cantidad integer NOT NULL CHECK (cantidad > 0),
    precio_unitario numeric(12, 2) NOT NULL CHECK (precio_unitario >= 0),
    PRIMARY KEY (pedido_cooperativa_id, producto_id_historico),
    CHECK (
        producto_catalogo_id IS NULL
        OR producto_catalogo_id = producto_id_historico
    )
);

CREATE INDEX productos_cooperativa_activos_idx
    ON productos (cooperativa_id, activo, nombre);

CREATE INDEX pedidos_comprador_recientes_idx
    ON pedidos (comprador_id, creado_en DESC);

CREATE INDEX pedidos_cooperativa_estado_recientes_idx
    ON pedidos_cooperativa (cooperativa_id, estado, creado_en DESC);

CREATE INDEX pedidos_cooperativa_recientes_idx
    ON pedidos_cooperativa (cooperativa_id, creado_en DESC);

CREATE INDEX pedidos_cooperativa_entregados_idx
    ON pedidos_cooperativa (cooperativa_id, entregado_en)
    WHERE estado = 'entregado';

CREATE INDEX pedidos_cooperativa_pedido_idx
    ON pedidos_cooperativa (pedido_id);
```

`producto_id_historico` conserva el identificador original aunque se elimine el producto; por ese motivo no tiene una clave foránea al catálogo. `producto_catalogo_id` sí es una referencia nullable a la fila actual: `ON DELETE SET NULL` permite borrar el producto sin perder el detalle del pedido. El servicio debe comprobar que cada producto agregado pertenece a la cooperativa del subpedido. Cada pedido general debe tener como máximo un subpedido por cooperativa, garantizado por `UNIQUE (pedido_id, cooperativa_id)`.

### Estados y transiciones

- En cada subpedido: `recibido` → `preparado` → `entregado`.
- No se permite retroceder estados ni entregar dos veces. El servicio debe comprobar el estado previo al actualizarlo; al pasar a `entregado`, fija `entregado_en` en la misma operación.
- El esquema valida el conjunto de estados y la coherencia entre `estado` y `entregado_en` en cada subpedido. La secuencia de transiciones debe protegerse en el servicio con una actualización condicional, por ejemplo `UPDATE ... WHERE id = $1 AND estado = $2`, verificando que se actualizó exactamente una fila.
- El MVP no contempla cancelaciones. Si se agregan, habrá que definir cuándo se devuelve stock, qué estados permiten cancelar y cómo se conserva el historial.
- El pedido general no tiene un estado propio persistido: su avance se deriva de los estados de sus subpedidos.

## 4. Decisiones de diseño

- **Cuentas y roles:** `usuarios` concentra autenticación y rol. Una cuenta con rol cooperativa referencia a su cooperativa; un comprador no. El hash debe generarse con un algoritmo para contraseñas, como Argon2id o bcrypt; nunca se guarda la contraseña original.
- **Pedido multi-cooperativa:** `pedidos` representa la compra confirmada por el comprador y `pedidos_cooperativa` separa la preparación/entrega por vendedor. Una cooperativa solo puede cambiar el estado de su subpedido. El checkout se asume atómico: si falta stock de cualquier producto, no se confirma ninguna parte del pedido.
- **Historial de venta:** cada línea conserva `producto_nombre` y `precio_unitario` vigentes al confirmar. Cambios futuros en el catálogo no alteran lo que se pidió ni el importe histórico. El total se calcula como `sum(cantidad * precio_unitario)` y no se almacena como un segundo dato que podría quedar inconsistente.
- **Borrar productos vendidos:** el producto del catálogo se puede borrar físicamente. La clave foránea nullable se pone en `NULL`, mientras que el ID histórico, nombre, cantidad y precio de cada línea quedan conservados. Así se preservan pedidos y reportes incluso después del borrado.
- **Auditoría de catálogo:** `actualizado_en` debe establecerse al insertar y actualizar el producto; el backend puede mantenerlo explícitamente en cada modificación o la implementación puede agregar un trigger.
- **Protección contra sobreventa:** al confirmar, la operación debe ejecutarse en una única transacción. Bloquear las filas de productos solicitados con `SELECT ... FOR UPDATE` en orden ascendente de ID, comprobar que todos están activos y tienen stock suficiente, descontar stock y crear pedido y líneas usando el precio/nombre leídos bajo esos bloqueos. Si falla cualquier paso, hacer rollback. Una alternativa equivalente es descontar con una condición atómica `stock >= cantidad` y verificar que cada actualización afectó una fila. No se debe leer stock y actualizarlo después sin bloqueo ni condición.
- **Privacidad y acceso:** solo las cuentas autorizadas deben consultar datos personales y pedidos. El comprador consulta sus propios pedidos; las cuentas cooperativa consultan solo productos y pedidos de su cooperativa. Conservar cuentas y pedidos mientras sean necesarios para operar y rendir ventas; definir un plazo de retención y proceso de eliminación/anonimización antes de operar con datos reales.
- **Integridad:** los borrados de entidades con referencias históricas usan `RESTRICT`; el producto es la excepción: su referencia actual se pone en `NULL` y la línea conserva los datos históricos. Los nombres y emails se validan en la aplicación; el índice único normaliza email con `lower()` para evitar duplicados por mayúsculas. El servicio debería guardar el email ya normalizado para mantener una representación canónica.

## 5. Consultas principales e índices

### Catálogo de una cooperativa

```sql
SELECT id, nombre, descripcion, precio, stock
FROM productos
WHERE cooperativa_id = $1
  AND activo = true
  AND stock > 0
ORDER BY nombre;
```

Usa `productos_cooperativa_activos_idx`.

### Confirmar un pedido multi-cooperativa (esquema transaccional)

1. Recibir las líneas con producto/cantidad; no aceptar precio enviado por el navegador como fuente de verdad.
2. Abrir una transacción y bloquear todos los productos solicitados, ordenados por ID ascendente, incluso si pertenecen a cooperativas distintas.
3. Comprobar que cada producto está activo y tiene stock suficiente.
4. Insertar un pedido general y un subpedido por cada cooperativa; guardar en cada línea el ID, nombre y precio vigentes, y descontar el stock.
5. Confirmar la transacción. Ante falta de stock, producto inactivo o error de escritura, revertir el pedido completo y devolver un error explícito.

### Pedidos recientes de una cooperativa

```sql
SELECT id AS pedido_cooperativa_id, pedido_id, estado, creado_en, entregado_en
FROM pedidos_cooperativa
WHERE cooperativa_id = $1
ORDER BY creado_en DESC
LIMIT $2;
```

Usa `pedidos_cooperativa_recientes_idx`. Para una lista filtrada por estado, usar `pedidos_cooperativa_estado_recientes_idx`. La vista del comprador debe consultar el pedido general y sus subpedidos.

### Ventas mensuales por producto

```sql
SELECT
    date_trunc(
        'month',
        pc.entregado_en AT TIME ZONE 'America/Argentina/Buenos_Aires'
    )::date AS mes,
    l.producto_id_historico,
    (array_agg(l.producto_nombre ORDER BY pc.entregado_en DESC))[1] AS producto,
    sum(l.cantidad) AS unidades_vendidas,
    sum(l.cantidad * l.precio_unitario) AS importe_ars
FROM pedidos_cooperativa AS pc
JOIN lineas_pedido AS l
    ON l.pedido_cooperativa_id = pc.id
WHERE pc.cooperativa_id = $1
  AND pc.estado = 'entregado'
  AND pc.entregado_en >= $2
  AND pc.entregado_en < $3
GROUP BY mes, l.producto_id_historico
ORDER BY mes DESC, importe_ars DESC;
```

El rango semiabierto `[desde, hasta)` facilita paginar periodos sin contar dos veces el límite. Se registra la entrega para que las ventas correspondan a operaciones completadas; `pedidos_cooperativa_entregados_idx` permite acotar por cooperativa y fecha. Los valores `$2` y `$3` deben construirse como los límites horarios del periodo en `America/Argentina/Buenos_Aires`.

Los índices son hipótesis iniciales basadas en estas consultas; medir con datos representativos y `EXPLAIN (ANALYZE, BUFFERS)` antes de sumar índices o materializar reportes.

## 6. Preguntas abiertas y riesgos

- El checkout se modela como todo-o-nada: si una cooperativa no tiene stock, se rechaza la confirmación completa. Si se prefiere confirmar parcialmente por cooperativa, hay que definirlo antes de implementar el flujo.
- ¿Se necesitan datos de contacto o dirección de entrega? No se agregan todavía porque no están definidos; si se incorporan, decidir cuáles son necesarios y quién puede consultarlos.
- ¿Hay que permitir cancelaciones, devoluciones o pagos? No forman parte del alcance actual. Su inclusión afecta estados, stock y definición de venta.
- ¿Debe conservarse el precio de catálogo con más de dos decimales o usarse otra moneda? La propuesta asume ARS con dos decimales.
- El esquema no impide por sí solo asignar un pedido a un usuario comprador; el servicio debe validar el rol del comprador y autorizar cada lectura/escritura por cooperativa o por comprador. También debe validar que los productos pertenezcan a la cooperativa de cada subpedido antes de crear sus líneas.
- La transición de estado y el descuento de stock requieren operaciones transaccionales y controles de concurrencia en el backend. El checkout multi-cooperativa debe bloquear filas de producto en orden estable para reducir deadlocks y probarse con solicitudes concurrentes antes de publicar el MVP.
- Este SQL es una propuesta inicial, no una migración aplicada. Al implementar, versionar cada cambio mediante las migraciones del backend y validar las restricciones con la versión concreta de PostgreSQL elegida.
