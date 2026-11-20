"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/shadcn/button";
import { Field, FieldDescription, FieldLabel } from "@/components/shadcn/field";
import { Spinner } from "@/components/shadcn/spinner";

// The cover is one of the post's images or a fresh upload; the server only accepts the author's own uploads.
export default function CoverPicker({ value, bodyImages, onChange, onUpload, disabled, uploading }) {
    const t = useTranslations("blog.editor");
    const fileRef = useRef(null);
    return (
        // The label names the group, not the Upload button, so that button keeps its own name.
        <Field className="gap-2" aria-labelledby="post-cover-label" aria-describedby="post-cover-note">
            <FieldLabel id="post-cover-label">{t("cover.label")}</FieldLabel>
            {value ? (
                // eslint-disable-next-line @next/next/no-img-element -- the author's own upload, shown as is
                <img src={value} alt={t("cover.current")} className="aspect-video w-full rounded-lg border bg-muted object-cover" />
            ) : (
                <p className="text-xs text-muted-foreground">{bodyImages.length ? t("cover.none") : t("cover.noneNoImages")}</p>
            )}
            {bodyImages.length > 0 && (
                <ul className="grid list-none grid-cols-3 gap-1.5 p-0" aria-label={t("cover.fromPost")}>
                    {bodyImages.map((url, index) => (
                        <li key={url}>
                            <button
                                type="button"
                                aria-label={t("cover.use", { n: index + 1 })}
                                aria-pressed={url === value}
                                disabled={disabled}
                                className="block aspect-square w-full cursor-pointer overflow-hidden rounded-md border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 aria-pressed:ring-2 aria-pressed:ring-primary"
                                onClick={() => onChange(url)}
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element -- thumbnails of the post's own images */}
                                <img src={url} alt="" className="size-full object-cover" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <div className="flex gap-2">
                <Button id="post-cover" type="button" variant="outline" size="sm" disabled={disabled || uploading} onClick={() => fileRef.current?.click()}>
                    {uploading && <Spinner />}
                    {t("cover.upload")}
                </Button>
                {value && <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(null)}>{t("cover.remove")}</Button>}
            </div>
            <FieldDescription id="post-cover-note" className="text-xs">{t("cover.note")}</FieldDescription>
            <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) onUpload(file);
                }}
            />
        </Field>
    );
}
