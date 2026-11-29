/** One row above a list: search and filters on the left, a count, and `actions` pushed right. */
export default function Toolbar({ search, filters, count, actions }) {
    return (
        <div className="mb-3 flex flex-wrap items-center gap-2">
            {search}
            {filters}
            {count}
            {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
        </div>
    );
}
