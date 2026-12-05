/**
 * Shared Oversight Header for Admin Student / Teacher / Parent Oversight Views.
 * Uses pure DOM construction (textContent) to prevent XSS and stays idempotent across refreshes.
 */
export function injectOversightHeader(roleLabel, subjectName) {
    const existing = document.getElementById('oversightHeaderBar');
    if (existing) existing.remove();

    const backMap = {
        Student: { href: '/protected/admin/students.html', label: 'Back to Students' },
        Teacher: { href: '/protected/admin/teachers.html', label: 'Back to Teachers' },
        Parent: { href: '/protected/admin/parents.html', label: 'Back to Parents' }
    };
    const backTarget = backMap[roleLabel] || { href: '/protected/admin/index.html', label: 'Back to Admin' };

    const nav = document.createElement('header');
    nav.id = 'oversightHeaderBar';
    nav.className = 'bg-slate-900 text-white px-6 py-4 shadow-md sticky top-0 z-40';

    const container = document.createElement('div');
    container.className = 'max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4';

    const left = document.createElement('div');
    left.className = 'flex items-center gap-3';

    const badge = document.createElement('span');
    badge.className = 'px-2.5 py-1 rounded-lg bg-blue-600 text-[10px] font-black uppercase tracking-widest';
    badge.textContent = `${roleLabel || 'Admin'} Oversight`;

    const subject = document.createElement('span');
    subject.className = 'font-bold text-sm text-slate-100';
    subject.textContent = subjectName || 'Record';

    left.appendChild(badge);
    left.appendChild(subject);

    const right = document.createElement('div');
    right.className = 'flex items-center gap-3';

    const backLink = document.createElement('a');
    backLink.href = backTarget.href;
    backLink.className = 'px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-100 transition';
    backLink.textContent = backTarget.label;

    const dashLink = document.createElement('a');
    dashLink.href = '/protected/admin/index.html';
    dashLink.className = 'px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white transition';
    dashLink.textContent = 'Admin Dashboard';

    right.appendChild(backLink);
    right.appendChild(dashLink);

    container.appendChild(left);
    container.appendChild(right);
    nav.appendChild(container);

    document.body.prepend(nav);
}
