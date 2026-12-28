import type { Packet } from '../../src/shared/model.ts'

export function Paper({ packet: p }: { packet: Packet }) {
  return (
    <article className="paper" lang="en" aria-label="英文履歷預覽">
      <h1>{p.name}</h1>
      {p.summary && (
        <section>
          <h2>Professional Summary</h2>
          <p>{p.summary}</p>
        </section>
      )}
      {p.skills.length > 0 && (
        <section>
          <h2>Skills</h2>
          <p>{p.skills.join(' · ')}</p>
        </section>
      )}
      <section>
        <h2>Professional Experience</h2>
        {p.experience.map((job, index) => (
          <div key={index} className="paper-job">
            <div className="paper-heading">
              <h3>{job.title}</h3>
              <time>{job.period}</time>
            </div>
            <p className="paper-company">{job.employer}</p>
            {job.projects.map((project, i) => (
              <div key={i} className="paper-project">
                {(project.title || i > 0) && <h4>{project.title ?? 'Other responsibilities'}</h4>}
                <ul>
                  {project.bullets.map((bullet, i) => (
                    <li key={i}>{bullet}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ))}
      </section>
      {!!p.education.length && (
        <section>
          <h2>Education</h2>
          {p.education.map((school, index) => (
            <div className="paper-school" key={index}>
              <div className="paper-heading">
                <h3>{school.school}</h3>
                <time>{school.period}</time>
              </div>
              <p>{school.qualification}</p>
              {!!school.results.length && <p>{school.results.join(' · ')}</p>}
              {!!school.awards.length && (
                <ul>
                  {school.awards.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>
      )}
      {!!p.languages.length && (
        <section>
          <h2>Languages</h2>
          <p>{p.languages.join(' · ')}</p>
        </section>
      )}
    </article>
  )
}
