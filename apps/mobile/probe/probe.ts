import { sanitizeMailHtml } from '@quant-os/quant-mail';
const result = sanitizeMailHtml('<p>x</p>', { blockRemoteImages: true });
const safe: string = result.safeHtml;
const count: number = result.blockedTrackersCount;
console.log(safe, count);
