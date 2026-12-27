import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import ProductPurchase from "@/components/product-purchase";
import { ArrowIcon } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import { getProductById, getRelatedProducts, products } from "@/lib/products";

type ProductPageProps = {
  params: Promise<{ id: string }>;
};

export function generateStaticParams() {
  return products.map((product) => ({ id: product.id }));
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { id } = await params;
  const product = getProductById(id);

  if (!product) {
    return { title: "Piece not found" };
  }

  return {
    title: product.name,
    description: product.description,
    openGraph: {
      title: `${product.name} | Still Form Studio`,
      description: product.description,
      type: "website",
      images: [product.image],
    },
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { id } = await params;
  const product = getProductById(id);

  if (!product) {
    notFound();
  }

  const related = getRelatedProducts(product);

  return (
    <main className="product-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span aria-hidden="true">/</span>
        <Link href="/#collection">{product.category}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{product.name}</span>
      </nav>

      <div className="product-detail">
        <div
          className="product-detail-image"
          style={{ backgroundColor: product.tone }}
        >
          <Image
            src={product.image}
            alt={product.imageAlt}
            fill
            priority
            sizes="(max-width: 760px) 100vw, 50vw"
            unoptimized
            className="product-detail-photo"
          />
          {product.label && (
            <span className="product-label">{product.label}</span>
          )}
        </div>

        <div className="product-detail-info">
          <p className="eyebrow">
            {product.category} · Still Form Objects
          </p>
          <h1 className="product-detail-title">{product.name}</h1>
          <p className="product-detail-price">{formatPrice(product.price)}</p>
          <p className="product-detail-description">{product.description}</p>

          <ProductPurchase product={product} />

          <div className="product-details-list">
            <p className="product-details-heading">The details</p>
            <ul>
              {product.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {related.length > 0 && (
        <section className="related-section" aria-labelledby="related-title">
          <div className="section-heading related-heading">
            <div>
              <p className="eyebrow">Pairs well with</p>
              <h2 id="related-title">
                More <em>to consider.</em>
              </h2>
            </div>
            <Link className="text-link" href="/#collection">
              View the collection <ArrowIcon />
            </Link>
          </div>

          <div className="product-grid related-grid">
            {related.map((item) => (
              <article className="product-card" key={item.id}>
                <Link
                  href={`/products/${item.id}`}
                  className="product-image-wrap"
                  style={{ backgroundColor: item.tone }}
                  aria-label={`View ${item.name}`}
                >
                  <Image
                    src={item.image}
                    alt={item.imageAlt}
                    fill
                    sizes="(max-width: 640px) 50vw, (max-width: 1000px) 33vw, 25vw"
                    unoptimized
                    className="product-image"
                  />
                  {item.label && (
                    <span className="product-label">{item.label}</span>
                  )}
                </Link>
                <div className="product-meta">
                  <div>
                    <h3>
                      <Link href={`/products/${item.id}`}>{item.name}</Link>
                    </h3>
                    <p>{item.category} · One considered essential</p>
                  </div>
                  <span className="product-price">
                    {formatPrice(item.price)}
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
