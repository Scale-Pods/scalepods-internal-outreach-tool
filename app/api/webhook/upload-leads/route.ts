import { clearSwrCache } from '@/lib/swr-cache';
import { NextResponse } from "next/server";

// Proxies a multipart/form-data lead upload (file + source + upload_id +
// campaign_id/campaign_key + source_file) straight through to the n8n
// webhook — the body is forwarded as-is since it must stay multipart, not JSON.
export async function POST(request: Request) {
    try {
        const contentLength = Number(request.headers.get("content-length") || 0);
        if (contentLength > 4.5 * 1024 * 1024) {
            return NextResponse.json({
                error: "File size exceeds the 4.5 MB upload limit. Please split your file into smaller files and upload them separately."
            }, { status: 413 });
        }

        const webhookUrl = process.env.UPLOAD_LEADS_WEBHOOK_URL || "https://n8n.srv1010832.hstgr.cloud/webhook/scalepods-leadupload";

        const formData = await request.formData();

        const response = await fetch(webhookUrl, {
            method: "POST",
            body: formData,
        });

        clearSwrCache();
        const text = await response.text();
        let data: any = null;
        try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }

        if (!response.ok) {
            return NextResponse.json(data || { error: "Failed to trigger upload webhook" }, { status: response.status });
        }

        return NextResponse.json(data, { status: response.status });
    } catch (error: any) {
        console.error("Upload leads proxy error:", error);
        return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: 500 });
    }
}
