# Paso 49: límites entre features en el frontend

En el backend, Biome ya impide que el dominio importe NestJS o Prisma (las flechas apuntan
hacia adentro). En este paso hacemos lo mismo en `apps/web`: no cambiamos de arquitectura,
solo ponemos por escrito (y en el linter) las reglas que la carpeta ya seguía casi siempre.

## La regla en una imagen

```
app/            páginas: componen features (pueden importar todo)
  │
  ▼
features/       negocio: orders → cart → catalog,  orders → auth
  │
  ▼
components/ui   piezas de UI genéricas (Button, Price…)
lib/            utilidades sin UI ni negocio (api-client, money, cn)
```

- **Nadie importa de `app/`.** Las páginas usan features, no al revés.
- **`components/` no conoce features.** Un `Button` no sabe qué es un pedido.
- **`lib/` no importa ni features ni components.** Es la base.
- **Entre features solo hacia abajo:** `orders` puede usar `cart`, `catalog` y `auth`;
  `cart` solo `catalog`; `catalog` y `auth` no usan a nadie. Así no hay ciclos.
- **Nada de `../` para salir de la carpeta.** Se usa el alias `@/`, que es lo que la regla
  revisa. Dentro de la misma feature, `./product` sigue bien.

Las reglas están en `biome.json` (bloques `overrides` con `noRestrictedImports`), igual que
las del backend. Si alguien rompe una, `pnpm lint` falla en local y en el CI, con un mensaje
en español que explica qué hacer.

## Qué había que arreglar

Al activar las reglas aparecieron 6 errores, en dos sitios:

1. **La cabecera vivía en `components/layout/`** pero usa el carrito, la sesión y las
   categorías. No es una pieza genérica: es parte del armazón de la página. Se movió a
   `app/_components/`. En Next.js, una carpeta que empieza con `_` es privada: no crea rutas.

2. **La ficha de producto (`catalog`) importaba el botón del carrito (`cart`)**, y `cart`
   ya importaba de `catalog`: un ciclo. Ahora `ProductDetail` recibe una función
   `renderPurchase` que dice qué mostrar para comprar, y quien los junta es la página, en
   `app/productos/[id]/product-view.tsx`. Bonus: el test ya no necesita `vi.mock`, le pasa
   su propia función.

   `ProductView` es de cliente (`'use client'`) porque pasa una función como prop, y las
   funciones no pueden viajar del servidor al navegador.

## Pruébalo

```bash
pnpm lint
```

Para ver la regla en acción, agrega temporalmente esta línea en
`apps/web/src/features/catalog/product.ts` y vuelve a correr `pnpm lint`:

```ts
import { readCart } from '@/features/cart/cart-cookie';
```

Verás el error "catalog es la feature base: no depende de otras features…". Bórrala después.

## Para la entrevista

- "No usé Clean Architecture en el frontend porque casi toda la lógica de negocio vive en
  el backend; organizo por features y hago cumplir el sentido de las dependencias con el
  linter, igual que en el backend."
- "Cuando dos features se necesitan, no se importan entre sí: la página las compone
  (inversión de dependencias con props / render props)."
