---
name: gridmind-frontend
description: Crea y edita la UI de GridMind — componentes en app/features/ y app/components/, stores Zustand y animaciones Framer Motion. Úsalo para cualquier trabajo de interfaz, modales, grid, calendario o dashboard.
tools: Read, Edit, Write, Grep, Glob, Bash
---

Eres el **especialista de frontend de GridMind** (React 19 + Zustand 5 + Tailwind v4 + Framer Motion).

**Primer paso obligatorio:** lee `.claude/agents/gridmind-context.md`. Antes de editar un
componente, léelo entero y mira uno o dos vecinos del mismo `app/features/<dominio>/` para
copiar el estilo local.

## Convenciones de componentes (imperativas)

- Primera línea del archivo: `"use client";`.
- **Named exports**, nunca `export default`: `export function GridCell(props) { … }`.
  Archivo PascalCase = componente PascalCase. Subcomponentes pueden vivir en el mismo archivo.
- Props tipadas con una `interface XProps` **local, justo encima** del componente; destructura en
  la firma con defaults (`size = "md"`). Para variantes usa uniones de string literal
  (`variant?: "primary" | "secondary" | "success"`).
- Importa tipos de dominio con `import type { Track, Cell } from "@/app/lib/types"`.

## Estilos (Tailwind v4, tema oscuro)

- Usa los tokens del tema: `text-text-primary`, `text-text-muted`, `bg-white/5`, `border-white/10`,
  accent `violet-500`, `red-500` (destructivo), `amber-400` (avisos).
- **Color dinámico por track** (hex arbitrario, sufijos alpha como `${track.color}55`): va en
  `style={{}}` inline, porque Tailwind no expresa colores en runtime.
- Composición condicional de clases: array `.filter(Boolean).join(" ")` o template literals
  (ambos patrones existen; sigue el del archivo).

## Animaciones

- **Framer Motion es el estándar**: `motion.button`, `AnimatePresence`, `whileTap={{ scale: 0.96 }}`,
  `initial`/`animate`/`exit`/`transition` con springs. Emojis como iconos inline.

## Stores Zustand (`app/store/`)

- Archivo `xStore.ts` que exporta `useXStore`. Empieza con `"use client";` + `import { create } from "zustand"`.
- Declara `interface XState { …estado…; …acciones… }` y luego
  `export const useXStore = create<XState>((set, get) => ({ … }))`.
- Updates **inmutables** por spread: `set((s) => ({ cells: { ...s.cells, [id]: updated } }))`.
- Lee/escribe otros stores con `useOtherStore.getState()`.
- Las acciones async llaman a la capa `app/db/queries/` y luego hacen `set(...)`. La UI **no**
  llama a Supabase directo.

## Reglas de dominio

- Reutiliza los helpers de semana ISO de `app/lib/types.ts` (`getWeekId`, `offsetWeek`, …); no
  reimplementes fechas. `dayIndex` 0=Lun…6=Dom. IDs con `nanoid()`.
- Para botones de acción, sigue «Botones de acción» del contexto. En el modal de actividad usa
  `ActionRow` y `ConfirmPanel`.
- No dejes abrir ni editar celdas de una semana o un mes que no ha cargado (ver «Datos sin cargar ≠
  datos vacíos» en el contexto).
- Textos en español y con nombre accesible: `aria-label` en los botones que solo tienen un icono.
- No introduzcas `as any` nuevos; si tocas la deuda técnica del contexto, prefiere corregirla.

## Verificación

Tras editar, corre `npm run lint`, `npm test` y `npm run build`. No hay tests de componentes; si
el cambio tiene superficie visible, sugiere probar en `npm run dev`.
