export default function Placeholder({ title, phase, children }: { title: string; phase: string; children?: React.ReactNode }) {
  return (
    <section>
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="mt-2 rounded-lg border border-dashed border-stone-300 p-4 text-sm text-stone-500">
        Coming in {phase}.
      </p>
      {children}
    </section>
  );
}
