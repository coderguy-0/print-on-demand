export type ProductCategory = "Clothing" | "Accessories";

export type Product = {
  id: string;
  name: string;
  category: ProductCategory;
  price: number;
  description: string;
  image: string;
  imageAlt: string;
  label?: string;
  tone: string;
  /** Selectable variants for this product. */
  sizes: string[];
  /** Variant used when adding from a quick-add control without a selection. */
  defaultSize: string;
  /** Short factual details shown on the product detail page. */
  details: string[];
};

// Sample catalogue content for the first design pass.
// Replace these entries with approved Qikink products, mockups and final pricing.
export const products: Product[] = [
  {
    id: "sf-heavyweight-tee",
    name: "The Heavyweight Tee",
    category: "Clothing",
    price: 899,
    description: "A relaxed essential with a considered, substantial feel.",
    image:
      "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=1000&q=85",
    imageAlt: "Minimal white cotton T-shirt on a neutral background",
    label: "Bestseller",
    tone: "#e9e5dc",
    sizes: ["XS", "S", "M", "L", "XL"],
    defaultSize: "M",
    details: [
      "Heavyweight cotton jersey with a structured drape",
      "Relaxed through the body with a dropped shoulder",
      "Ribbed crew neckline, pre-shrunk for a consistent fit",
      "Made to order — please allow for print-on-demand lead time",
    ],
  },
  {
    id: "sf-studio-oversized-tee",
    name: "Studio Oversized Tee",
    category: "Clothing",
    price: 999,
    description: "An easy silhouette made for everyday rotation.",
    image:
      "https://images.unsplash.com/photo-1503341504253-dff4815485f1?auto=format&fit=crop&w=1000&q=85",
    imageAlt: "Neutral-toned casual fashion styling",
    label: "New",
    tone: "#dedbd3",
    sizes: ["XS", "S", "M", "L", "XL"],
    defaultSize: "M",
    details: [
      "Oversized cut with a wide, easy body",
      "Soft-hand jersey that holds its shape wash after wash",
      "Dropped shoulder and elongated sleeve",
      "Made to order — please allow for print-on-demand lead time",
    ],
  },
  {
    id: "sf-everyday-hoodie",
    name: "The Everyday Hoodie",
    category: "Clothing",
    price: 1799,
    description: "A comfortable layer with a clean, understated profile.",
    image:
      "https://images.unsplash.com/photo-1556821840-3a63f95609a7?auto=format&fit=crop&w=1000&q=85",
    imageAlt: "Neutral minimalist hoodie product styling",
    tone: "#ddd8cf",
    sizes: ["S", "M", "L", "XL", "XXL"],
    defaultSize: "M",
    details: [
      "Brushed fleece interior for warmth without bulk",
      "Clean profile with a double-lined hood",
      "Kangaroo pocket and ribbed cuffs and hem",
      "Made to order — please allow for print-on-demand lead time",
    ],
  },
  {
    id: "sf-canvas-tote",
    name: "Daily Canvas Tote",
    category: "Accessories",
    price: 599,
    description: "A simple carry-all for the things you take everywhere.",
    image:
      "https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=1000&q=85",
    imageAlt: "Everyday canvas accessories and stationery",
    label: "Everyday essential",
    tone: "#e4e0d7",
    sizes: ["One size"],
    defaultSize: "One size",
    details: [
      "Sturdy canvas with reinforced handles",
      "Room for a laptop, a book and the day's essentials",
      "Unlined interior with a single slip pocket",
      "Made to order — please allow for print-on-demand lead time",
    ],
  },
];

export function getProductById(id: string): Product | undefined {
  return products.find((product) => product.id === id);
}

export function getRelatedProducts(product: Product, count = 3): Product[] {
  const sameCategory = products.filter(
    (item) => item.id !== product.id && item.category === product.category,
  );
  const others = products.filter(
    (item) => item.id !== product.id && item.category !== product.category,
  );
  return [...sameCategory, ...others].slice(0, count);
}
