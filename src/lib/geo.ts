import { Request } from 'express';

export interface GeoInfo {
  ip_address: string | null;
  ip_country: string | null;
  ip_city: string | null;
}

export function getClientInfo(req: Request): { userAgent: string | null; geo: GeoInfo } {
  const userAgent = req.headers['user-agent'] || null;

  // Get IP address from various headers (for proxied requests)
  const ip =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    (req.headers['x-real-ip'] as string) ||
    req.socket.remoteAddress ||
    null;

  // Note: For production, you'd use a geo-IP service like MaxMind
  // For now, we just capture the IP
  const geo: GeoInfo = {
    ip_address: ip,
    ip_country: null,
    ip_city: null,
  };

  return { userAgent, geo };
}

export function getDeviceType(userAgent: string | null): 'desktop' | 'mobile' | 'tablet' | 'unknown' {
  if (!userAgent) return 'unknown';

  const ua = userAgent.toLowerCase();

  if (/tablet|ipad|playbook|silk/i.test(ua)) {
    return 'tablet';
  }

  if (/mobile|iphone|ipod|android.*mobile|windows phone|blackberry/i.test(ua)) {
    return 'mobile';
  }

  if (/windows|macintosh|linux/i.test(ua)) {
    return 'desktop';
  }

  return 'unknown';
}
