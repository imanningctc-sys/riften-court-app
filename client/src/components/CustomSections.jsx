export function CustomSections({ sections, empty = 'No custom notices have been entered.' }) {
  if (!sections?.length) return empty ? <p className="muted">{empty}</p> : null;
  return (
    <div className="stack">
      {sections.map((section) => (
        <div className="panel notice" key={section.id}>
          <strong>{section.title}</strong>
          <div className="legal-body">{section.body}</div>
        </div>
      ))}
    </div>
  );
}
