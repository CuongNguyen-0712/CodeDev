"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { PortableText } from "@portabletext/react";
import createImageUrlBuilder from "@sanity/image-url";
import CodeBlock from "@/components/ui/codeBlock";
import FlowBlock from "@/components/learning/flow/flowBlock";
import { ImageLightbox } from "@/components/ui/imageLightbox";
import { ImageWithFallback } from "@/components/ui/imageWithFallback";
import { imageSource } from "@/lib/media/imageSource";
import { isAllowedMediaUrl } from "@/lib/media/mediaOrigins.mjs";

import {
    LuCircleAlert,
    LuCircleCheck,
    LuExternalLink,
    LuInfo,
    LuTriangleAlert,
    LuZap,
} from "react-icons/lu";

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || "4sw0c7mz";
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET || "production";
// Inlined at build time by next.config.js (env.NEXT_PUBLIC_MEDIA_ORIGINS).
const MEDIA_ORIGINS = (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || "https://res.cloudinary.com").split(",");
const imageBuilder = (projectId && dataset) ? createImageUrlBuilder({ projectId, dataset }) : null;

function urlForImage(source) {
    if (!imageBuilder || !source?.asset) return null;
    try {
        return imageBuilder.image(source).auto("format").fit("max").url();
    } catch {
        return null;
    }
}


// Only http(s), mailto, in-page (#) and site-relative links; javascript:, data: and protocol-relative (//) are dropped.
const safeHref = (raw) => {
    // Browsers drop tab/CR/LF inside a URL and read a backslash as "/", so "/\x" and "/<TAB>/x" mean "//x".
    const href = typeof raw === "string" ? raw.replace(/[\t\n\r]/g, "").trim() : "";
    return /^(https?:|mailto:)/i.test(href) || href.startsWith("#") || (href.startsWith("/") && !/^\/[/\\]/.test(href)) ? href : null;
};

function Callout({ value }) {
    const t = useTranslations("shell.portableText");
    const { type, content, title } = value || {};
    const normalizedType = String(type || "info").toLowerCase();

    const config = {
        info: {
            icon: <LuInfo />,
            title: title || t("note"),
            className: "callout_info",
        },
        warning: {
            icon: <LuTriangleAlert />,
            title: title || t("warning"),
            className: "callout_warning",
        },
        success: {
            icon: <LuCircleCheck />,
            title: title || t("success"),
            className: "callout_success",
        },
        error: {
            icon: <LuCircleAlert />,
            title: title || t("error"),
            className: "callout_error",
        },
        danger: {
            icon: <LuCircleAlert />,
            title: title || t("danger"),
            className: "callout_error",
        },
        tip: {
            icon: <LuZap />,
            title: title || t("tip"),
            className: "callout_tip",
        },
    };

    const current = config[normalizedType] || config.info;

    return (
        <div className={`callout ${current.className}`}>
            <div className="callout_header">
                <span className="callout_icon">{current.icon}</span>
                {current.title && <span className="callout_title">{current.title}</span>}
            </div>
            <div className="callout_content">
                {typeof content === "string" ? (
                    content
                ) : Array.isArray(content) ? (
                    <PortableTextRenderer value={content} />
                ) : (
                    content
                )}
            </div>
        </div>
    );
}

function ImageBlock({ value }) {
    const t = useTranslations("shell.portableText");
    const tl = useTranslations("shell.lightbox");
    const { alt, caption } = value || {};
    const imageUrl = imageSource(urlForImage(value)) || imageSource(value?.asset?.url) || imageSource(value?.url);

    if (!imageUrl) return null;

    return (
        <figure className="lesson_image_wrapper">
            <ImageLightbox src={imageUrl} alt={alt || t("figure")} caption={caption} label={tl("viewLarger")} className="lesson_image_button">
                <ImageWithFallback
                    src={imageUrl}
                    alt={alt || t("figure")}
                    loading="lazy"
                    className="lesson_image"
                />
            </ImageLightbox>
            {caption && <figcaption className="lesson_image_caption">{caption}</figcaption>}
        </figure>
    );
}

// Lesson diagram from an allowed media origin (Cloudinary, or local Payload outside production); width/height reserve space to avoid layout shift.
function MediaImage({ value }) {
    const t = useTranslations("shell.portableText");
    const tl = useTranslations("shell.lightbox");
    const { url, alt, caption, width, height } = value || {};
    if (!isAllowedMediaUrl(url, MEDIA_ORIGINS)) return null;

    return (
        <figure className="lesson_image_wrapper">
            <ImageLightbox src={url} alt={alt || ""} caption={caption} label={alt ? t("viewLargerAlt", { alt }) : tl("viewLarger")} className="lesson_image_button">
                <ImageWithFallback
                    src={url}
                    alt={alt || ""}
                    width={width || undefined}
                    height={height || undefined}
                    loading="lazy"
                    decoding="async"
                    className="lesson_image h-auto"
                />
            </ImageLightbox>
            {caption && <figcaption className="lesson_image_caption">{caption}</figcaption>}
        </figure>
    );
}

const IFRAME_HOSTS = new Set(["www.youtube.com", "youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com", "player.vimeo.com", "vimeo.com"]);

const isIframeUrl = (value) => {
    try {
        const { protocol, hostname } = new URL(value);
        return protocol === "https:" && IFRAME_HOSTS.has(hostname);
    } catch {
        return false;
    }
};

function VideoEmbed({ value }) {
    const t = useTranslations("shell.portableText");
    const { url, title } = value || {};
    if (!url) return null;

    // Support YouTube embed conversion (anchored: the host itself must be YouTube)
    let embedUrl = url;
    const ytMatch = url.match(/^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/);
    if (ytMatch) {
        embedUrl = `https://www.youtube.com/embed/${ytMatch[1]}`;
    }

    const isIframe = isIframeUrl(embedUrl);
    if (!isIframe && !isAllowedMediaUrl(url, MEDIA_ORIGINS)) return null;

    return (
        <div className="lesson_video_container">
            {isIframe ? (
                <iframe
                    src={embedUrl}
                    title={title || t("video")}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="lesson_video_iframe"
                />
            ) : (
                <video controls className="lesson_video_player" src={url}>
                    {t("noVideo")}
                </video>
            )}
        </div>
    );
}

// `types`: extra block renderers supplied by the page (e.g. `challengeEmbed` in a lesson).
// Unknown block types without a renderer are skipped.
export default function PortableTextRenderer({ value, types = null }) {
    if (!value || (Array.isArray(value) && value.length === 0)) {
        return null;
    }

    return (
        <PortableText
            value={value}
            onMissingComponent={false}
            components={{
                types: {
                    codeBlock: ({ value }) => <CodeBlock value={value} />,
                    callout: ({ value }) => <Callout value={value} />,
                    image: ({ value }) => <ImageBlock value={value} />,
                    cloudinaryImage: ({ value }) => <MediaImage value={value} />,
                    video: ({ value }) => <VideoEmbed value={value} />,
                    flowDiagram: ({ value }) => <FlowBlock value={value} fallback={value?.poster ? <MediaImage value={{ ...value.poster, alt: value.alt, caption: value.caption }} /> : null} />,
                    challengeEmbed: () => null,
                    ...types,
                },
                marks: {
                    strong: ({ children }) => <strong className="lesson_strong">{children}</strong>,
                    em: ({ children }) => <em className="lesson_em">{children}</em>,
                    code: ({ children }) => <code className="lesson_inline_code">{children}</code>,
                    underline: ({ children }) => <u className="lesson_underline">{children}</u>,
                    "strike-through": ({ children }) => <del className="lesson_strike">{children}</del>,
                    link: ({ value, children }) => {
                        const href = safeHref(value?.href);
                        if (!href) return <>{children}</>;
                        const isExternal = /^https?:/i.test(href);
                        return (
                            <a
                                href={href}
                                target={isExternal ? "_blank" : undefined}
                                rel={isExternal ? "noopener noreferrer" : undefined}
                                className="lesson_link"
                            >
                                {children}
                                {isExternal && <LuExternalLink className="lesson_external_icon" />}
                            </a>
                        );
                    },
                },
                block: {
                    h1: ({ children }) => <h1 className="lesson_h1">{children}</h1>,
                    h2: ({ children }) => <h2 className="lesson_h2">{children}</h2>,
                    h3: ({ children }) => <h3 className="lesson_h3">{children}</h3>,
                    h4: ({ children }) => <h4 className="lesson_h4">{children}</h4>,
                    normal: ({ children }) => <p className="lesson_p">{children}</p>,
                    blockquote: ({ children }) => <blockquote className="lesson_quote">{children}</blockquote>,
                },
                list: {
                    bullet: ({ children }) => <ul className="lesson_ul">{children}</ul>,
                    number: ({ children }) => <ol className="lesson_ol">{children}</ol>,
                },
                listItem: {
                    bullet: ({ children }) => <li className="lesson_li_bullet">{children}</li>,
                    number: ({ children }) => <li className="lesson_li_number">{children}</li>,
                },
            }}
        />
    );
}
