import { useEffect, useState } from 'react'

/** Tiny hash router: "#/customers", "#/customers/<id>", "#/devices", … so pages can be linked and reloaded. */
export type Route = { section: string; id?: string }

function parse(hash: string): Route {
  const [section, id] = hash.replace(/^#\/?/, '').split('/')
  return { section: section || 'customers', id: id ? decodeURIComponent(id) : undefined }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parse(window.location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

export const href = (section: string, id?: string) => `#/${section}${id ? `/${encodeURIComponent(id)}` : ''}`
