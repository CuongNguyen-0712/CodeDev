/** The destructive card at the foot of a detail page; `children` are its blocks (text, then the action row). */
export default function DangerZone({ children }) {
    return (
        <section className="mt-10 rounded-lg border border-destructive/50" aria-label="Danger zone">
            {children}
        </section>
    );
}
