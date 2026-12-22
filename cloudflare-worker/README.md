# سرور ابری زبان‌جو (joy) روی Cloudflare Workers + D1

این پوشه شامل بک‌اند کامل Cloudflare Worker و دیتابیس Cloudflare D1 (مشابه معماری پروژهٔ درس‌نگار) است تا کاربران بتوانند حساب بسازند، پیشرفت، یادداشت‌ها، جمله‌های ذخیره‌شده و جلسه‌های خود را روی کلادفلر همگام‌سازی کنند و تلفظ `/api/pronounce` نیز مستقیماً روی لبهٔ کلادفلر سرویس‌دهی شود.

## استقرار فعلی

- **فرانت:** `https://zabanjo-app.pages.dev` (Cloudflare Pages، پروژهٔ `zabanjo-app`)
- **بک‌اند:** `https://zabanjo-api.mohammadjavadsharifi98.workers.dev` (Worker `zabanjo-api`)
- **دیتابیس:** D1 `zabanjo-db` (`b98ecc3d-1b43-406f-bb20-5b62832340d9`)
- **پروکسی هم‌دامنه:** `functions/api/[[path]].ts` تمام درخواست‌های `/api/*` را روی همان دامنهٔ Pages به Worker فوروارد می‌کند تا حتی در شبکه‌هایی که `*.workers.dev` مسدود است بدون مشکل کار کند.

## به‌روزرسانی بعدی

```bash
# بک‌اند (Worker)
cd cloudflare-worker && npx wrangler deploy

# فرانت (Pages)
npm run build && npx wrangler pages deploy dist --project-name zabanjo-app --branch main
```
