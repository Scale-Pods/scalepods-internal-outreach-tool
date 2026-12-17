"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
    UploadCloud, FileSpreadsheet, ChevronLeft, Loader2, CheckCircle2, AlertTriangle, X, Megaphone, MessageSquare, ArrowRight, Mail, PhoneCall, Check,
} from "lucide-react";
import * as XLSX from "xlsx";
import { WhatsAppCampaignStudio } from "@/components/campaigns/whatsapp-campaign-studio";

const CAMPAIGN_OPTIONS = Array.from({ length: 10 }, (_, i) => {
    const id = i + 1;
    return { id, key: `scalepods_campaign_${id}`, label: `Campaign ${id}` };
});

const SOURCE_OPTIONS = [
    { value: "country_upload", label: "Country Upload" },
    { value: "manual", label: "Manual" },
    { value: "api", label: "API" },
    { value: "cold_outreach", label: "Cold Outreach" },
];

type OutreachChannelValue = "email" | "whatsapp" | "voice";

const OUTREACH_CHANNEL_OPTIONS: {
    value: OutreachChannelValue;
    label: string;
    icon: typeof Mail;
    activeClass: string;
}[] = [
    {
        value: "email",
        label: "Email",
        icon: Mail,
        activeClass: "bg-blue-50 border-blue-300 text-blue-800 shadow-xs",
    },
    {
        value: "whatsapp",
        label: "WhatsApp",
        icon: MessageSquare,
        activeClass: "bg-emerald-50 border-emerald-300 text-emerald-800 shadow-xs",
    },
    {
        value: "voice",
        label: "Voice",
        icon: PhoneCall,
        activeClass: "bg-cyan-50 border-cyan-300 text-cyan-800 shadow-xs",
    },
];

const ACCEPTED_EXTENSIONS = [".csv", ".xlsx", ".xls"];
const MAX_FILE_SIZE_BYTES = 4.5 * 1024 * 1024; // 4.5 MB Vercel serverless payload limit
const FILE_SIZE_ERROR_MESSAGE = "File size exceeds the 4.5 MB upload limit. Please split your file into smaller files and upload them separately.";

interface PreviewData {
    headers: string[];
    rows: any[][];
    totalRows: number;
}

type UploadState = "idle" | "uploading" | "success" | "error";

export default function UploadLeadsPage() {
    const router = useRouter();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [activeTab, setActiveTab] = useState<string>("upload");
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<PreviewData | null>(null);
    const [parseError, setParseError] = useState<string | null>(null);
    const [campaignId, setCampaignId] = useState<string>("");
    const [source, setSource] = useState<string>("country_upload");
    const [selectedChannels, setSelectedChannels] = useState<OutreachChannelValue[]>(["email", "whatsapp", "voice"]);
    const [isDragging, setIsDragging] = useState(false);

    const [uploadState, setUploadState] = useState<UploadState>("idle");
    const [uploadResult, setUploadResult] = useState<any>(null);
    const [uploadErrors, setUploadErrors] = useState<string[]>([]);
    const [campaignNames, setCampaignNames] = useState<Record<string, string>>({});

    // Real campaign names (same source as Assign Person / Studio), shown in brackets in the dropdown.
    useEffect(() => {
        let cancelled = false;
        fetch("/api/campaigns/aliases")
            .then((res) => (res.ok ? res.json() : null))
            .then((json) => {
                if (!cancelled && json?.aliases) setCampaignNames(json.aliases);
            })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    // Name first so it is never the part that gets clipped in the narrow dropdown.
    const campaignName = (c: { id: number }) => campaignNames[String(c.id)] || "";
    const campaignLabel = (c: { id: number; label: string }) =>
        campaignName(c) ? `${campaignName(c)} (${c.label})` : `${c.label} (not named yet)`;

    useEffect(() => {
        if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search);
            const tab = params.get("tab");
            if (tab === "studio") {
                setActiveTab("studio");
            }
            const cId = params.get("campaign_id");
            if (cId) {
                setCampaignId(cId);
            }
        }
    }, []);

    const resetUploadStatus = () => {
        setUploadState("idle");
        setUploadResult(null);
        setUploadErrors([]);
    };

    const parseFile = useCallback((f: File) => {
        setParseError(null);
        setPreview(null);
        resetUploadStatus();

        if (f.size > MAX_FILE_SIZE_BYTES) {
            setParseError(FILE_SIZE_ERROR_MESSAGE);
            setUploadState("error");
            setUploadErrors([FILE_SIZE_ERROR_MESSAGE]);
            setFile(null);
            if (fileInputRef.current) fileInputRef.current.value = "";
            return;
        }

        const ext = "." + (f.name.split(".").pop() || "").toLowerCase();
        if (!ACCEPTED_EXTENSIONS.includes(ext)) {
            setParseError(`Unsupported file type "${ext}". Please upload a .csv, .xlsx or .xls file.`);
            setFile(null);
            return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = e.target?.result;
                const workbook = XLSX.read(data, { type: "array" });
                const sheetName = workbook.SheetNames[0];
                const sheet = workbook.Sheets[sheetName];
                const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });

                if (rows.length === 0) {
                    setParseError("The file appears to be empty.");
                    return;
                }

                const headers = (rows[0] || []).map((h: any) => String(h ?? "").trim());
                const dataRows = rows.slice(1);

                setPreview({
                    headers,
                    rows: dataRows.slice(0, 10),
                    totalRows: dataRows.length,
                });
                setFile(f);
            } catch (err: any) {
                console.error("Failed to parse file:", err);
                setParseError("Could not parse this file. Make sure it's a valid CSV or Excel file.");
            }
        };
        reader.onerror = () => setParseError("Failed to read the file.");
        reader.readAsArrayBuffer(f);
    }, []);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (f) parseFile(f);
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        const f = e.dataTransfer.files?.[0];
        if (f) parseFile(f);
    };

    const clearFile = () => {
        setFile(null);
        setPreview(null);
        setParseError(null);
        resetUploadStatus();
        if (fileInputRef.current) fileInputRef.current.value = "";
    };

    const toggleChannel = (channel: OutreachChannelValue) => {
        setSelectedChannels(prev =>
            prev.includes(channel) ? prev.filter(c => c !== channel) : [...prev, channel]
        );
    };

    const canUpload = !!file && !!campaignId && selectedChannels.length > 0 && !parseError && uploadState !== "uploading";

    const handleUpload = async () => {
        if (!file || !campaignId || selectedChannels.length === 0) return;

        if (file.size > MAX_FILE_SIZE_BYTES) {
            setUploadState("error");
            setUploadErrors([FILE_SIZE_ERROR_MESSAGE]);
            return;
        }

        setUploadState("uploading");
        setUploadErrors([]);

        try {
            const campaign = CAMPAIGN_OPTIONS.find(c => String(c.id) === campaignId);
            const uploadId = crypto.randomUUID();

            const formData = new FormData();
            formData.append("file", file);
            formData.append("source", source);
            formData.append("upload_id", uploadId);
            formData.append("campaign_id", String(campaign?.id ?? campaignId));
            formData.append("outreach_channels", JSON.stringify(selectedChannels));
            if (campaign?.key) formData.append("campaign_key", campaign.key);
            formData.append("source_file", file.name);

            const res = await fetch("/api/webhook/upload-leads", {
                method: "POST",
                body: formData,
            });

            if (res.status === 413) {
                setUploadState("error");
                setUploadErrors([FILE_SIZE_ERROR_MESSAGE]);
                return;
            }

            const text = await res.text().catch(() => "");
            let json: any = null;
            try { json = text ? JSON.parse(text) : null; } catch { json = { error: text }; }

            const errorStr = json?.error || text || "";
            const isPayloadTooLarge = res.status === 413 || 
                String(errorStr).includes("FUNCTION_PAYLOAD_TOO_LARGE") || 
                String(errorStr).includes("Payload Too Large");

            if (isPayloadTooLarge) {
                setUploadState("error");
                setUploadErrors([FILE_SIZE_ERROR_MESSAGE]);
                return;
            }

            if (!res.ok || json?.success === false) {
                setUploadState("error");
                const errors = Array.isArray(json?.errors) && json.errors.length > 0
                    ? json.errors
                    : [errorStr || "Upload failed. Please try again."];
                setUploadErrors(errors);
                return;
            }

            setUploadState("success");
            setUploadResult(json);
        } catch (err: any) {
            console.error("Upload failed:", err);
            setUploadState("error");
            const msg = err?.message || "";
            if (msg.includes("413") || msg.includes("FUNCTION_PAYLOAD_TOO_LARGE") || msg.includes("Payload Too Large")) {
                setUploadErrors([FILE_SIZE_ERROR_MESSAGE]);
            } else {
                setUploadErrors([msg || "Network error while uploading."]);
            }
        }
    };

    const selectedCampaign = CAMPAIGN_OPTIONS.find(c => String(c.id) === campaignId);

    return (
        <div className="space-y-5 sm:space-y-6 pb-8 sm:pb-12 pt-4 sm:pt-6 px-1 sm:px-4 md:px-6 max-w-7xl mx-auto">
            <div className="flex items-center gap-3">
                <Button variant="ghost" size="sm" className="gap-1.5 text-slate-500 -ml-2" onClick={() => router.push("/dashboard/campaigns")}>
                    <ChevronLeft className="h-4 w-4" /> Back to Campaigns
                </Button>
            </div>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
                    <div className="flex items-center gap-3">
                        <div className={`p-2.5 rounded-xl text-white shadow-sm transition-colors ${activeTab === "studio" ? "bg-emerald-600" : "bg-violet-600"}`}>
                            {activeTab === "studio" ? <MessageSquare className="h-5 w-5" /> : <UploadCloud className="h-5 w-5" />}
                        </div>
                        <div>
                            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                                {activeTab === "studio" ? "WhatsApp Campaign Studio" : "Upload Leads"}
                            </h1>
                            <p className="text-sm text-slate-500">
                                {activeTab === "studio"
                                    ? "Authoritative knowledge base, OpenAI sequence previews, and live WhatsApp outreach activation"
                                    : "Upload a CSV or Excel file, assign it to a campaign, and send it for processing"}
                            </p>
                        </div>
                    </div>

                    <TabsList className="bg-slate-100 p-1 rounded-xl h-auto w-full sm:w-auto grid grid-cols-2 sm:inline-flex border border-slate-200">
                        <TabsTrigger
                            value="upload"
                            className="gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-xs font-semibold rounded-lg data-[state=active]:bg-white data-[state=active]:text-slate-900 shadow-none data-[state=active]:shadow-sm truncate"
                        >
                            <UploadCloud className="h-4 w-4 shrink-0" />
                            <span className="truncate">Upload Leads</span>
                        </TabsTrigger>
                        <TabsTrigger
                            value="studio"
                            className="gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-xs font-semibold rounded-lg data-[state=active]:bg-white data-[state=active]:text-emerald-700 shadow-none data-[state=active]:shadow-sm truncate"
                        >
                            <MessageSquare className="h-4 w-4 text-emerald-600 shrink-0" />
                            <span className="truncate">WhatsApp Studio</span>
                        </TabsTrigger>
                    </TabsList>
                </div>

                <TabsContent value="upload" className="space-y-6 mt-0">
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Left: upload zone + preview */}
                        <Card className="lg:col-span-2 border-border shadow-sm bg-white">
                            <CardContent className="p-4 sm:p-6 space-y-5">
                                <div>
                                    <Label className="text-xs font-bold uppercase text-slate-500 mb-2 block">File</Label>
                                    {!file ? (
                                        <div
                                            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                                            onDragLeave={() => setIsDragging(false)}
                                            onDrop={handleDrop}
                                            onClick={() => fileInputRef.current?.click()}
                                            className={`py-12 rounded-2xl border-2 border-dashed text-center cursor-pointer transition-colors ${isDragging ? "border-violet-400 bg-violet-50" : "border-slate-200 bg-slate-50 hover:bg-slate-100/70"
                                                }`}
                                        >
                                            <UploadCloud className="h-9 w-9 text-slate-400 mx-auto mb-3" />
                                            <p className="text-sm font-semibold text-slate-700">Drag &amp; drop your file here, or click to browse</p>
                                            <p className="text-xs text-slate-400 mt-1">Accepts .csv, .xlsx, .xls</p>
                                            <input
                                                ref={fileInputRef}
                                                type="file"
                                                accept=".csv,.xlsx,.xls,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                                                className="hidden"
                                                onChange={handleFileChange}
                                            />
                                        </div>
                                    ) : (
                                        <div className="flex items-center justify-between p-4 rounded-xl border border-border bg-slate-50">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 shrink-0">
                                                    <FileSpreadsheet className="h-5 w-5" />
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-sm font-bold text-slate-900 truncate">{file.name}</p>
                                                    <p className="text-xs text-slate-500">{(file.size / 1024).toFixed(1)} KB {preview ? `· ${preview.totalRows.toLocaleString()} rows` : ""}</p>
                                                </div>
                                            </div>
                                            <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600" onClick={clearFile}>
                                                <X className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    )}
                                    {parseError && (
                                        <p className="text-xs text-rose-600 mt-2 flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" /> {parseError}</p>
                                    )}
                                </div>

                                {preview && (
                                    <div>
                                        <Label className="text-xs font-bold uppercase text-slate-500 mb-2 block">
                                            Preview (first {Math.min(10, preview.rows.length)} of {preview.totalRows.toLocaleString()} rows)
                                        </Label>
                                        <div className="overflow-auto max-h-72 rounded-lg border border-border">
                                            <table className="w-full text-left text-xs">
                                                <thead className="bg-slate-50 text-slate-500 font-bold uppercase sticky top-0">
                                                    <tr>
                                                        {preview.headers.map((h, i) => (
                                                            <th key={i} className="px-3 py-2 whitespace-nowrap">{h || `Column ${i + 1}`}</th>
                                                        ))}
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-border">
                                                    {preview.rows.map((row, ri) => (
                                                        <tr key={ri} className="hover:bg-slate-50">
                                                            {preview.headers.map((_, ci) => (
                                                                <td key={ci} className="px-3 py-2 text-slate-600 whitespace-nowrap max-w-[200px] truncate">{row[ci] ?? ""}</td>
                                                            ))}
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        {/* Right: campaign assignment + submit */}
                        <Card className="border-border shadow-sm bg-white h-fit">
                            <CardContent className="p-4 sm:p-6 space-y-5">
                                <div>
                                    <Label className="text-xs font-bold uppercase text-slate-500 mb-2 flex items-center gap-1.5">
                                        <Megaphone className="h-3.5 w-3.5" /> Assign to Campaign
                                    </Label>
                                    <Select value={campaignId} onValueChange={setCampaignId} disabled={!file}>
                                        <SelectTrigger className="h-10 w-full" title={selectedCampaign ? campaignLabel(selectedCampaign) : undefined}>
                                            <SelectValue placeholder="Select a campaign...">
                                                {selectedCampaign ? (campaignName(selectedCampaign) || selectedCampaign.label) : undefined}
                                            </SelectValue>
                                        </SelectTrigger>
                                        <SelectContent>
                                            {CAMPAIGN_OPTIONS.map(c => (
                                                <SelectItem key={c.id} value={String(c.id)}>
                                                    {campaignLabel(c)}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    {!file && <p className="text-[11px] text-slate-400 mt-1.5">Upload a file first to assign a campaign.</p>}
                                    {selectedCampaign && (
                                        <p className="text-[11px] text-slate-500 mt-1.5 break-words">
                                            {selectedCampaign.label}{campaignName(selectedCampaign) ? ` — ${campaignName(selectedCampaign)}` : " — not named yet"}
                                        </p>
                                    )}
                                </div>

                                <div>
                                    <Label className="text-xs font-bold uppercase text-slate-500 mb-2 block">Source</Label>
                                    <Select value={source} onValueChange={setSource}>
                                        <SelectTrigger className="h-10">
                                            <SelectValue placeholder="Select source..." />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {SOURCE_OPTIONS.map(s => (
                                                <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <Label className="text-xs font-bold uppercase text-slate-500">Outreach Channels</Label>
                                        <span className="text-[11px] font-medium text-slate-400">
                                            {selectedChannels.length}/3 selected
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2">
                                        {OUTREACH_CHANNEL_OPTIONS.map(ch => {
                                            const isSelected = selectedChannels.includes(ch.value);
                                            const Icon = ch.icon;
                                            return (
                                                <button
                                                    key={ch.value}
                                                    type="button"
                                                    aria-pressed={isSelected}
                                                    onClick={() => toggleChannel(ch.value)}
                                                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-xs font-semibold transition-all ${
                                                        isSelected
                                                            ? ch.activeClass
                                                            : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700"
                                                    }`}
                                                >
                                                    <Icon className="h-3.5 w-3.5 shrink-0" />
                                                    <span>{ch.label}</span>
                                                    {isSelected && <Check className="h-3 w-3 shrink-0" />}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {selectedChannels.length === 0 ? (
                                        <p className="text-[11px] text-rose-600 mt-1.5 flex items-center gap-1">
                                            <AlertTriangle className="h-3 w-3 shrink-0" />
                                            Select at least 1 outreach channel to upload.
                                        </p>
                                    ) : !selectedChannels.includes("email") ? (
                                        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5 mt-2">
                                            Email verification &amp; Instantly sync will be skipped.
                                        </p>
                                    ) : null}
                                </div>

                                <Button
                                    className="w-full h-11 gap-2 bg-violet-600 hover:bg-violet-700 text-white rounded-xl"
                                    disabled={!canUpload}
                                    onClick={handleUpload}
                                >
                                    {uploadState === "uploading" ? (
                                        <><Loader2 className="h-4 w-4 animate-spin" /> Uploading...</>
                                    ) : (
                                        <><UploadCloud className="h-4 w-4" /> Upload &amp; Send</>
                                    )}
                                </Button>

                                {uploadState === "success" && (
                                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs space-y-2">
                                        <p className="font-bold flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Upload accepted — processing</p>
                                        {uploadResult?.upload_id && <p className="font-mono text-[10px] text-emerald-700 break-all">Upload ID: {uploadResult.upload_id}</p>}
                                        {selectedCampaign && <p>Assigned to <span className="font-bold">{selectedCampaign.label}</span> ({campaignNames[String(selectedCampaign.id)] || selectedCampaign.key})</p>}
                                        {Array.isArray(uploadResult?.outreach_channels) && uploadResult.outreach_channels.length > 0 && (
                                            <p>
                                                Channels:{" "}
                                                <span className="font-semibold capitalize">
                                                    {uploadResult.outreach_channels.join(", ")}
                                                </span>
                                            </p>
                                        )}
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="w-full h-auto py-2 mt-2 text-xs font-semibold text-emerald-800 bg-emerald-100/70 border-emerald-300 hover:bg-emerald-200/80 gap-1.5 whitespace-normal text-left"
                                            onClick={() => setActiveTab("studio")}
                                        >
                                            <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                                            <span className="flex-1">Open WhatsApp Studio for {selectedCampaign?.label || `Campaign ${campaignId}`}</span>
                                            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                                        </Button>
                                    </div>
                                )}

                                {uploadState === "error" && (
                                    <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-1">
                                        <p className="font-bold flex items-center gap-1.5"><AlertTriangle className="h-4 w-4" /> Upload failed</p>
                                        {uploadErrors.map((err, i) => <p key={i}>{err}</p>)}
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    </div>
                </TabsContent>

                <TabsContent value="studio" className="mt-0">
                    <WhatsAppCampaignStudio initialCampaignId={campaignId ? Number(campaignId) : 9} />
                </TabsContent>
            </Tabs>
        </div>
    );
}
