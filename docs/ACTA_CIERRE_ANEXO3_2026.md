# Acta de Cierre de Validación — Anexo N.° 3 (I.E.E. "San Ramón", 2026)

- **Periodo evaluado:** IV bimestre 2026
- **Estado de ejecución:** Consolidado CLI preparado en modo **`--dry-run` por defecto** (`npm run anexo3:dry-run`). **No se ejecutó `--apply`** ni se modificaron datos en Upstash Redis, notas del Bloque IV, respaldos previos ni semáforo de avance.
- **Seguridad y rutas:** No se expusieron credenciales, códigos de acceso ni rutas privadas en código, logs ni `public/`. Los scripts `scripts/import-siagie-2026.ts`, `scripts/validate-docentes-2026.ts` y `scripts/sync-anexo3-2026.ts` rechazan cualquier ruta de entrada o salida ubicada dentro de `public/` (incluidos enlaces simbólicos).

## 1. Política de comportamiento parametrizada (`escala_confirmada`)

- **Fuente:** `Criterios_Comportamiento.pdf` (solo hechos observables y registrados en el bimestre; escala vigesimal `0–20`).
- **Interfaz de conducta:** selector manual **Equivalencia (AD/A/B/C)** retirado del bloque VI; el cálculo interno permanece desacoplado de la vista.
- **Candado obligatorio activo (`< 14`):** toda calificación de conducta menor que `14` (`0–13`) exige **descripción cualitativa obligatoria** como bloqueo estricto al guardar tanto en el servidor (`PUT /api/aulas/:id`, `PATCH /api/aulas/:id/bloque` para bloque `V_VI`) como en la interfaz de usuario.
- **`escala_confirmada` parametrizada por defecto:** **`ESCALA_B`** (`11–13` Regular / `00–10` Deficiente), configurable vía `COMPORTAMIENTO_ESCALA_CONFIRMADA` o `--escala-comportamiento` (`ESCALA_A`, `ESCALA_B` o `pendiente`).
- **Estado del desempate:** `PROVISIONAL_SIN_DESEMPATE_DIRECCION`
- **Nota de auditoría:** ante la falta de desempate explícito de Dirección —cuya respuesta literal fue `"como en el documento que te envié"`—, se parametriza **`ESCALA_B`** (`11–13` Regular / `00–10` Deficiente) de forma provisional y auditable; **Escala A** (`12–13` Regular / `00–11` Deficiente) permanece seleccionable por configuración sin alterar el candado `< 14`.

| Escala | Muy Bueno | Bueno | Regular | Deficiente | Origen en el PDF |
| --- | --- | --- | --- | --- | --- |
| **Escala A** (configurable) | `18–20` | `14–17` | `12–13` | `00–11` | Tabla de criterios para auxiliares |
| **Escala B** (parametrizada por defecto) | `18–20` | `14–17` | `11–13` | `00–10` | Cuadro superior y referencia rápida |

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

## 4. Comando CLI consolidado (`--dry-run` por defecto)

```bash
npm run anexo3:dry-run -- --docentes <ruta-privada.json> --auxiliares <ruta-privada.json> --criterios <ruta-privada.json>
```

*(Para aplicar en el entorno real cuando existan `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`, añadir explícitamente `--apply`; crea respaldo de 30 días sin tocar Bloque IV, respaldos previos, claves ni semáforo.)*
