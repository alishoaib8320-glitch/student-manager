export default function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <div className="page-heading sims-page-header">
      <div className="sims-page-header__text">
        {eyebrow ? <p className="page-heading__eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {description ? <p className="page-heading__description">{description}</p> : null}
      </div>
      {actions ? <div className="page-heading__actions">{actions}</div> : null}
    </div>
  );
}
