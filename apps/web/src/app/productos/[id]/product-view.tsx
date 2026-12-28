'use client';

import { AddToCart } from '@/features/cart/add-to-cart';
import { ProductDetail } from '@/features/catalog/product-detail';

/**
 * Junta dos features: la ficha (catalog) y el botón de compra (cart). Vive en app/ porque
 * componer features es trabajo de la página; así catalog no necesita importar a cart.
 * Es de cliente porque pasa una función (renderPurchase), y las funciones no viajan del
 * servidor al navegador.
 */
export function ProductView({ id }: { id: string }) {
  return (
    <ProductDetail
      id={id}
      renderPurchase={({ productId, quantity }) => (
        <AddToCart productId={productId} quantity={quantity} />
      )}
    />
  );
}
