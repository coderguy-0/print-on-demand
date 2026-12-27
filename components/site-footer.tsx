import Link from "next/link";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-top">
        <Link className="footer-wordmark" href="/">
          STILL FORM
          <br />
          <span>STUDIO</span>
        </Link>
        <p>
          Considered everyday forms.
          <br />A quieter kind of statement.
        </p>
        <div className="footer-links">
          <Link href="/#collection">Shop collection</Link>
          <Link href="/#story">Our approach</Link>
          <a href="mailto:hello@stillformstudio.in">Get in touch</a>
          <a href="#top">Instagram ↗</a>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© 2026 STILL FORM STUDIO. ALL RIGHTS RESERVED.</span>
        <span>MADE WITH INTENTION · INDIA</span>
        <span>PRIVACY · SHIPPING · RETURNS</span>
      </div>
    </footer>
  );
}
