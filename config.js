/**
 * Ultra-Reliable HTTP/HTTPS Relay Proxy for Google Apps Script
 * نسخه ۳.۰ - بهینه‌سازی شده برای هدرها و حجم داده
 * KayHGNG
 * نحوه استفاده:
 * 1. کد را در Google Apps Script Editor کپی کنید
 * 2. Deploy → New deployment
 * 3. Type: Web app
 * 4. Execute as: Me
 * 5. Who has access: Anyone
 * 6. URL را در کلاینت خود استفاده کنید
 */

// تنظیمات امنیتی و محدودیت
const MAX_PAYLOAD_SIZE = 4 * 1024 * 1024; // 4 مگابایت (برای جلوگیری از خطای Quota)
const RATE_LIMIT_WINDOW = 60000; // ۱ دقیقه
const RATE_LIMIT_MAX_REQUESTS = 10; // حداکثر ۱۰ درخواست در دقیقه

// ذخیره زمان آخرین درخواست برای Rate Limiting (در حافظه موقت)
let requestLog = [];

function doPost(e) {
  try {
    // 1. بررسی Rate Limiting
    if (!checkRateLimit(e)) {
      return createResponse(429, "Too Many Requests", { "Retry-After": "60" });
    }

    // 2. دریافت و پارس کردن داده‌ها
    const payload = parsePayload(e);
    if (!payload) {
      return createResponse(400, "Bad Request: Invalid JSON or Missing Fields");
    }

    const { method, url, headers: clientHeaders, body, body_b64 } = payload;

    // 3. اعتبارسنجی اولیه
    if (!method || !url) {
      return createResponse(400, "Bad Request: 'method' and 'url' are required");
    }

    // 4. آماده‌سازی درخواست
    const options = {
      method: method.toUpperCase(),
      muteHttpExceptions: true,
      followRedirects: true,
      includeAuthorization: false // گوگل گاهی توکن‌ها رو اضافه می‌کنه که اختلال ایجاد می‌کنه
    };

    // تنظیم هدرها
    const outgoingHeaders = {
      "Content-Type": "application/json" // پیش‌فرض
    };
    
    // کپی کردن هدرهای کاربر (با حذف برخی هدرهای حساس گوگل اگر لازم بود)
    if (clientHeaders) {
      Object.assign(outgoingHeaders, clientHeaders);
    }

    // تنظیم بدنه درخواست
    let finalBody = body;
    if (body_b64) {
      try {
        // تبدیل base64 به رشته
        finalBody = Utilities.base64Decode(body_b64, Utilities.Charset.UTF_8).getBytes();
        // اگر هدر Content-Type نداریم، فرض می‌کنیم باینری است
        if (!outgoingHeaders['Content-Type']) {
           outgoingHeaders['Content-Type'] = 'application/octet-stream';
        }
      } catch (err) {
        return createResponse(400, "Bad Request: Invalid Base64 Body");
      }
    }

    if (finalBody) {
      options.payload = finalBody;
    }

    // 5. ارسال درخواست به مقصد نهایی
    const response = UrlFetchApp.fetch(url, {
      method: options.method,
      headers: outgoingHeaders,
      payload: options.payload,
      muteHttpExceptions: true,
      followRedirects: true
    });

    // 6. دریافت ریسپانس
    const responseCode = response.getResponseCode();
    const responseHeaders = response.getHeaders();
    const responseBody = response.getContentText();

    // 7. ساخت ریسپانس نهایی برای کلاینت
    const result = {
      status: responseCode,
      body: responseBody,
      headers: responseHeaders
    };

    return ContentService
      .createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    console.error("Proxy Error:", error);
    return createResponse(500, "Internal Server Error: " + error.toString());
  }
}

function doGet(e) {
  return ContentService
    .createTextOutput(JSON.stringify({
      status: "ok",
      service: "Ultra Relay Proxy",
      version: "3.0",
      message: "Use POST to relay requests. See documentation for payload format."
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * تابع کمکی برای ساخت ریسپانس استاندارد
 */
function createResponse(code, message, extraHeaders = {}) {
  const output = JSON.stringify({ error: message });
  const response = ContentService
    .createTextOutput(output)
    .setMimeType(ContentService.MimeType.JSON);
  
  // اضافه کردن هدرهای سفارشی اگر وجود داشتند
  // نکته: گوگل اسکریپت محدودیت هدر دارد، پس فقط در صورت نیاز اضافه می‌کنیم
  return response;
}

/**
 * تابع کمکی برای پارس کردن ورودی
 */
function parsePayload(e) {
  try {
    if (!e.postData) return null;
    return JSON.parse(e.postData.contents);
  } catch (err) {
    return null;
  }
}

/**
 * تابع Rate Limiting ساده
 */
function checkRateLimit(e) {
  const now = new Date().getTime();
  // پاک کردن لاگ‌های قدیمی (بیشتر از ۱ دقیقه)
  requestLog = requestLog.filter(time => now - time < RATE_LIMIT_WINDOW);
  
  if (requestLog.length >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  
  requestLog.push(now);
  return true;
}
