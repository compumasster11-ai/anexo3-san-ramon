# Acta de Cierre de Validación — Anexo N.° 3 (I.E.E. "San Ramón", 2026)

- **Periodo evaluado:** IV bimestre 2026
- **Estado de ejecución:** Validación parametrizada (`--dry-run` por defecto). **No se ejecutó `--apply`** ni se modificaron datos en Upstash Redis, notas del Bloque IV, respaldos previos ni semáforo de avance.
- **Seguridad y rutas:** No se expusieron credenciales, códigos de acceso ni rutas privadas en código, respuestas ni carpetas públicas.

## 1. Política de comportamiento parametrizada (`escala_confirmada`)

- **Fuente:** `Criterios_Comportamiento.pdf` (solo hechos observables y registrados en el bimestre; escala vigesimal `0–20`).
- **Candado obligatorio activo (`< 14`):** toda calificación de conducta menor que `14` (`0–13`) exige **descripción cualitativa obligatoria** como bloqueo estricto al guardar tanto en el servidor (`PUT /api/aulas/:id`, `PATCH /api/aulas/:id/bloque` para bloque `V_VI`) como en la interfaz de usuario.
- **Estado de `escala_confirmada`:** `null` (**pendiente de desempate**; parametrizado mediante variable de entorno opcional `COMPORTAMIENTO_ESCALA_CONFIRMADA` y bandera `--escala-comportamiento` en el validador).
- **Respuesta literal de Dirección:** `"como en el documento que te envié"`
- **Motivo del pendiente de desempate:** el documento presenta dos rangos distintos únicamente para la nota **`11`**:

| Escala | Muy Bueno | Bueno | Regular | Deficiente | Origen en el PDF |
| --- | --- | --- | --- | --- | --- |
| **Escala A** | `18–20` | `14–17` | `12–13` | `00–11` | Tabla de criterios para auxiliares |
| **Escala B** | `18–20` | `14–17` | `11–13` | `00–10` | Cuadro superior y referencia rápida |

- **Impacto sobre el candado `< 14`:** ninguno. Bajo **Escala A** y **Escala B**, toda nota de `0` a `13` pertenece a *Deficiente* o *Regular*, por lo que la exigencia de descripción cualitativa obligatoria se mantiene intacta en ambos escenarios.

## 2. Cruce consolidado validado (sin cambios)

- **Accesos proyectados:** **127** (`116` docentes únicos tras unificar `ASCENCIO`/`ASCENSIO DEL CAMPO, JULIA SOCORRO` sobre `117` registros base + `10` auxiliares + `1` Admin/PIP).
- **Cobertura curricular y aulas:** **80/80 secciones** coincidentes (0 faltantes, 0 sobrantes), `800` asignaciones docentes (`INGLES` normalizado a `INGLES COMO LENGUA EXTRANJERA`) y `80` tutorías.
- **Auxiliares validados:**
  - `9` auxiliares con `turno: null` normalizados a `manana` (`75` aulas), incluyendo **Edith Jhudy Chugden Toledo** (DNI `43049212`, `7` aulas: `2L, 2N, 2O, 2P, 3L, 3M, 3O`).
  - `1` auxiliar en `tarde`: **Lin Revirt Vargas Angulo** (DNI `40555291`, `5` aulas: `1Q–1U`).

## 3. Observaciones no bloqueantes conservadas

1. **Pares con doble grafía/variante pendientes de confirmar:**
   - `ASTOPILCO ALIAGA, ANTONIO AMADEO` / `ASTOPILCO ALIGA, ANTONIO AMADEO`
   - `FLORES ARANA, DORIAN` / `FLORES ARANA, DORIAN LEANDRO`
   - `TERAN MURRUGARRA, HENRRY` / `TERAN MURRUGARRA, HENRY`
2. **Nombre truncado:**
   - `GUEVARA BECERRA DE CORONADO, SANDRA MARIBE`

## 4. Próximos pasos antes de ejecutar `--apply`

1. Confirmación formal de Dirección para desempatar **`ESCALA_A`** (`12–13 / 00–11`) vs. **`ESCALA_B`** (`11–13 / 00–10`) y fijar `COMPORTAMIENTO_ESCALA_CONFIRMADA` (o `--escala-comportamiento`).
2. Configurar las variables de entorno privadas de Upstash Redis (`UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`) en el entorno de ejecución seguro (local o Render), nunca en el repositorio ni en `public/`.
3. Confirmar si se desean unificar los 3 pares de grafía y completar el nombre truncado (no bloqueantes).
4. Mantener excluidos de GitHub/Render cualquier archivo adjunto temporal de datos de personal o estudiantes.
