/**
 * SEO Helper Module
 * Provides utilities for managing page titles and meta tags dynamically
 */

/**
 * Update document title and meta description
 * @param {string} title - Page title
 * @param {string} description - Meta description (max 160 characters)
 * @param {Object} ogMeta - Open Graph meta tags
 */
export const setPageMeta = (title, description, ogMeta = {}) => {
  // Set page title
  document.title = title;

  // Update meta description
  let metaDescription = document.querySelector('meta[name="description"]');
  if (!metaDescription) {
    metaDescription = document.createElement("meta");
    metaDescription.setAttribute("name", "description");
    document.head.appendChild(metaDescription);
  }
  metaDescription.setAttribute("content", description);

  // Update Open Graph tags if provided
  if (ogMeta.title) {
    let ogTitle = document.querySelector('meta[property="og:title"]');
    if (!ogTitle) {
      ogTitle = document.createElement("meta");
      ogTitle.setAttribute("property", "og:title");
      document.head.appendChild(ogTitle);
    }
    ogTitle.setAttribute("content", ogMeta.title);
  }

  if (ogMeta.description) {
    let ogDescription = document.querySelector(
      'meta[property="og:description"]',
    );
    if (!ogDescription) {
      ogDescription = document.createElement("meta");
      ogDescription.setAttribute("property", "og:description");
      document.head.appendChild(ogDescription);
    }
    ogDescription.setAttribute("content", ogMeta.description);
  }

  if (ogMeta.image) {
    let ogImage = document.querySelector('meta[property="og:image"]');
    if (!ogImage) {
      ogImage = document.createElement("meta");
      ogImage.setAttribute("property", "og:image");
      document.head.appendChild(ogImage);
    }
    ogImage.setAttribute("content", ogMeta.image);
  }

  if (ogMeta.url) {
    let ogUrl = document.querySelector('meta[property="og:url"]');
    if (!ogUrl) {
      ogUrl = document.createElement("meta");
      ogUrl.setAttribute("property", "og:url");
      document.head.appendChild(ogUrl);
    }
    ogUrl.setAttribute("content", ogMeta.url);
  }
};

/**
 * Create structured data (JSON-LD) for search engines
 * @param {Object} schema - JSON-LD schema object
 */
export const setStructuredData = (schema) => {
  let script = document.querySelector('script[type="application/ld+json"]');
  if (!script) {
    script = document.createElement("script");
    script.setAttribute("type", "application/ld+json");
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(schema);
};

/**
 * Organization structured data
 */
export const getOrganizationSchema = () => ({
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "SupportMI",
  url: "https://igi.iravya.ai", // Update with your actual URL
  description:
    "Support Management Platform for efficient ticket and enquiry management",
  sameAs: [
    // Add your social media profiles here
    // 'https://www.facebook.com/supportmi',
    // 'https://www.linkedin.com/company/supportmi',
  ],
  contactPoint: {
    "@type": "ContactPoint",
    telephone: "+1-XXXXXXXXXX", // Update with your phone number
    contactType: "Customer Service",
  },
});

/**
 * BreadcrumbList structured data
 */
export const getBreadcrumbSchema = (breadcrumbs) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: breadcrumbs.map((item, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: item.name,
    item: item.url,
  })),
});

/**
 * Update canonical URL
 * @param {string} url - Canonical URL
 */
export const setCanonicalUrl = (url) => {
  let canonical = document.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement("link");
    canonical.setAttribute("rel", "canonical");
    document.head.appendChild(canonical);
  }
  canonical.setAttribute("href", url);
};

export default {
  setPageMeta,
  setStructuredData,
  getOrganizationSchema,
  getBreadcrumbSchema,
  setCanonicalUrl,
};
