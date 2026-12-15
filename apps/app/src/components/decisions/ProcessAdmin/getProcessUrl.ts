/** No locale prefix: the proxy sends each visitor to the process in their own language. */
export function getProcessUrl(slug: string) {
  const path = `/decisions/${slug}`;

  return typeof window === 'undefined'
    ? path
    : `${window.location.origin}${path}`;
}
