// 1x1 transparent GIF pixel (43 bytes)
export const TRACKING_PIXEL = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

export const PIXEL_HEADERS = {
  'Content-Type': 'image/gif',
  'Content-Length': TRACKING_PIXEL.length.toString(),
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  'Pragma': 'no-cache',
  'Expires': '0',
};
