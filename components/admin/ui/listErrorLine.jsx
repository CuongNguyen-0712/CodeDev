/** The "Couldn't load" line of a list section, with a Retry button. */
export default function ListErrorLine({ noun, onRetry }) {
    return (
        <p className="p-4 text-sm">
            Couldn&apos;t load the {noun}.{" "}
            <button type="button" onClick={onRetry} className="font-medium text-primary-ink hover:underline">Retry</button>
        </p>
    );
}
