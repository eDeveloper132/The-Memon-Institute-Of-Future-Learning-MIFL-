/**
 * MIFL General UI Components (TypeScript)
 */

function escapeUiHtml(value: unknown): string {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, (ch) => {
        switch (ch) {
            case '&': return '&amp;';
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '"': return '&quot;';
            case "'": return '&#39;';
            default: return ch;
        }
    });
}

/**
 * Pure Priority+ calculation for responsive laptop/desktop navbar links.
 * Returns how many leading links fit cleanly inside `containerWidth` without
 * horizontal overflow; when not all links fit, reserves space for the "More" button.
 */
export function computeVisibleNavLinkCount(
    containerWidth: number,
    itemWidths: number[],
    moreBtnWidth = 88,
    gapPx = 4
): number {
    if (!Array.isArray(itemWidths) || itemWidths.length === 0) return 0;
    if (!Number.isFinite(containerWidth) || containerWidth <= 0) return 0;

    const totalWidth = itemWidths.reduce(
        (sum, w, idx) => sum + Math.max(0, w) + (idx > 0 ? gapPx : 0),
        0
    );
    if (totalWidth <= containerWidth) {
        return itemWidths.length;
    }

    const available = Math.max(0, containerWidth - Math.max(0, moreBtnWidth) - gapPx);
    let used = 0;
    let visibleCount = 0;

    for (let i = 0; i < itemWidths.length; i++) {
        const w = Math.max(0, itemWidths[i] ?? 0);
        const needed = visibleCount > 0 ? w + gapPx : w;
        if (used + needed <= available) {
            used += needed;
            visibleCount += 1;
        } else {
            break;
        }
    }

    return visibleCount;
}

class UINavbar extends HTMLElement {
    private mobileMenuOpen = false;
    private _userData: any = null;
    private _rendered = false;
    private _notifFilter: 'unread' | 'all' = 'unread';
    private _loadingNotifs = false;
    private _roleLinks: { label: string; href: string; icon: string }[] = [];
    private _navResizeObserver: ResizeObserver | null = null;
    private _resizeRafId: number | null = null;
    private _boundWindowResize: (() => void) | null = null;

    set userData(value: any) {
        this._userData = value;
        if (this._rendered && value) {
            this.renderLinks(value);
        }
    }

    get userData() {
        return this._userData;
    }

    connectedCallback(): void {
        const rawTitle = this.getAttribute('title') || 'MIFL';
        const safeTitle = escapeUiHtml(rawTitle);
        this.innerHTML = `
            <nav class="bg-white shadow-md sticky top-0 z-[1000] w-full">
                <div class="w-full max-w-[1920px] mx-auto px-3 sm:px-5 lg:px-6 py-2.5 flex items-center justify-between gap-2 lg:gap-4">
                    <h1 id="navTitle" title="${safeTitle}" class="text-lg sm:text-xl xl:text-2xl font-bold text-blue-600 cursor-pointer whitespace-nowrap truncate max-w-[165px] sm:max-w-[220px] lg:max-w-[175px] xl:max-w-[210px] 2xl:max-w-[250px] shrink-0">${safeTitle}</h1>

                    <!-- Adaptive Laptop & Desktop Navigation (Priority+ Overflow) -->
                    <div id="navLinksWrapper" class="hidden lg:flex flex-1 min-w-0 items-center gap-1">
                        <div id="navLinks" class="flex items-center gap-1 min-w-0 flex-nowrap overflow-hidden">
                            <!-- Links injected here -->
                        </div>
                        <div id="navMoreWrapper" class="relative shrink-0 hidden">
                            <button type="button" id="navMoreBtn" aria-haspopup="true" aria-expanded="false" class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs xl:text-sm font-bold text-gray-600 hover:text-blue-600 hover:bg-gray-50 transition whitespace-nowrap">
                                <span id="navMoreLabel">More</span>
                                <span id="navMoreCount" class="px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[10px] font-black leading-none">0</span>
                                <i class="fa-solid fa-chevron-down text-[10px] opacity-70"></i>
                            </button>
                            <div id="navMoreMenu" class="hidden absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-xl border border-gray-100 py-1.5 z-[1002] max-h-[70vh] overflow-y-auto">
                                <!-- Overflow links injected here -->
                            </div>
                        </div>
                    </div>

                    <div class="flex items-center gap-1.5 sm:gap-2.5 xl:gap-3 shrink-0">
                        <!-- Connection Status -->
                        <div id="connectionStatus" class="w-2.5 h-2.5 rounded-full bg-gray-300 transition-colors duration-500 shrink-0" title="Checking connection..."></div>

                        <!-- Notification Bell -->
                        <div class="relative shrink-0">
                            <button type="button" id="notificationBellBtn" aria-label="Notifications" class="text-gray-400 hover:text-blue-600 transition p-2 hover:bg-blue-50 rounded-xl relative">
                                <i class="fa-solid fa-bell text-lg"></i>
                                <span id="notificationBadge" class="absolute top-1.5 right-1.5 bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center hidden">0</span>
                            </button>
                            <!-- Dropdown -->
                            <div id="notificationDropdown" class="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1.5rem)] bg-white rounded-xl shadow-xl border border-gray-100 hidden z-[1001] max-h-96 flex-col">
                                <div class="p-3 border-b border-gray-100 flex justify-between items-center bg-gray-50 rounded-t-xl">
                                    <div class="flex items-center gap-2">
                                        <h3 class="font-bold text-gray-700 text-sm">Notifications</h3>
                                        <div class="flex bg-gray-200/70 rounded-lg p-0.5 text-[10px] font-bold">
                                            <button type="button" id="notifTabUnread" class="px-2 py-0.5 rounded-md bg-white text-blue-600 shadow-sm transition">Unread</button>
                                            <button type="button" id="notifTabAll" class="px-2 py-0.5 rounded-md text-gray-500 hover:text-gray-800 transition">All</button>
                                        </div>
                                    </div>
                                    <button type="button" id="markAllReadBtn" class="text-xs text-blue-600 hover:underline font-semibold">Mark all read</button>
                                </div>
                                <div id="notificationList" class="overflow-y-auto flex-1 p-2 space-y-1">
                                    <div class="text-center text-sm text-gray-500 py-4 italic">Loading...</div>
                                </div>
                            </div>
                        </div>

                        <!-- User Profile Area -->
                        <div id="profileTrigger" class="flex items-center gap-2.5 px-2 2xl:px-3 py-1.5 rounded-2xl hover:bg-gray-50 cursor-pointer transition active:scale-95 group shrink-0">
                            <div class="hidden 2xl:flex flex-col text-right">
                                <span id="userName" class="text-gray-900 font-bold text-sm leading-none truncate max-w-[120px]">Loading...</span>
                                <span id="userRoleBadge" class="text-[10px] text-blue-500 font-black uppercase tracking-tighter mt-1">...</span>
                            </div>
                            <div class="w-9 h-9 xl:w-10 xl:h-10 rounded-xl bg-blue-100 border-2 border-white shadow-sm overflow-hidden flex items-center justify-center shrink-0">
                                <img id="navAvatar" src="" alt="User" class="w-full h-full object-cover hidden">
                                <i id="navAvatarPlaceholder" class="fa-solid fa-user text-blue-400"></i>
                            </div>
                        </div>
                        
                        <button type="button" id="logoutBtn" aria-label="Sign Out" class="hidden sm:flex text-gray-400 hover:text-red-500 transition p-2 hover:bg-red-50 rounded-xl shrink-0">
                            <i class="fa-solid fa-power-off text-lg"></i>
                        </button>

                        <!-- Mobile & Tablet Menu Toggle -->
                        <button type="button" id="mobileMenuToggle" aria-label="Open Navigation Menu" class="lg:hidden text-gray-600 hover:text-blue-600 transition p-2 hover:bg-blue-50 rounded-xl active:scale-95 shrink-0">
                            <i class="fa-solid fa-bars-staggered text-2xl"></i>
                        </button>
                    </div>
                </div>
            </nav>

            <!-- Mobile & Tablet Slide-over Menu -->
            <div id="mobileMenuOverlay" class="fixed inset-0 bg-black/50 z-[2000] hidden transition-opacity duration-300 opacity-0"></div>
            <div id="mobileSidebar" class="fixed inset-y-0 left-0 w-80 max-w-[85vw] bg-white z-[2001] transform -translate-x-full transition-transform duration-300 ease-out shadow-2xl flex flex-col">
                <div class="p-6 border-b border-gray-100 flex justify-between items-center">
                    <div class="min-w-0">
                        <h2 class="text-xl font-bold text-blue-600 truncate">${safeTitle}</h2>
                        <p class="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">Navigation Menu</p>
                    </div>
                    <button type="button" id="closeMobileMenu" aria-label="Close Navigation Menu" class="text-gray-400 hover:text-gray-600 p-2 text-2xl shrink-0">&times;</button>
                </div>
                
                <!-- Mobile User Info -->
                <div class="p-6 bg-gray-50 flex items-center gap-4">
                    <div class="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-bold text-xl shadow-lg shadow-blue-200 shrink-0">
                        <i class="fa-solid fa-user"></i>
                    </div>
                    <div class="min-w-0">
                        <p id="mobileUserName" class="font-bold text-gray-900 leading-none truncate">Loading...</p>
                        <p id="mobileUserRole" class="text-[10px] text-blue-500 font-black uppercase tracking-widest mt-1">...</p>
                    </div>
                </div>

                <div id="mobileNavLinks" class="flex-1 overflow-y-auto p-4 space-y-1">
                    <!-- Mobile links injected here -->
                </div>

                <div class="p-4 border-t border-gray-100 space-y-3">
                    <button type="button" id="mobileLogoutBtn" class="w-full flex items-center justify-center gap-3 py-3 rounded-2xl bg-red-50 text-red-600 font-bold hover:bg-red-100 transition active:scale-95">
                        <i class="fa-solid fa-power-off"></i> Sign Out
                    </button>
                    <p class="text-[10px] text-gray-300 text-center font-medium">MIFL Education System v1.0</p>
                </div>
            </div>
        `;
        
        this._rendered = true;
        this.setupEventListeners();
        this.setupResponsiveObserver();
        if (this._userData) {
            this.renderLinks(this._userData);
            this.loadNotifications();
        }
    }

    disconnectedCallback(): void {
        if (this._navResizeObserver) {
            this._navResizeObserver.disconnect();
            this._navResizeObserver = null;
        }
        if (this._boundWindowResize && typeof window !== 'undefined') {
            window.removeEventListener('resize', this._boundWindowResize);
            this._boundWindowResize = null;
        }
        if (this._resizeRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
            cancelAnimationFrame(this._resizeRafId);
            this._resizeRafId = null;
        }
    }

    private setupResponsiveObserver(): void {
        const scheduleReflow = () => {
            if (this._resizeRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
                cancelAnimationFrame(this._resizeRafId);
            }
            if (typeof requestAnimationFrame !== 'undefined') {
                this._resizeRafId = requestAnimationFrame(() => {
                    this._resizeRafId = null;
                    this.reflowResponsiveNavLinks();
                });
            } else {
                this.reflowResponsiveNavLinks();
            }
        };

        const wrapper = this.querySelector('#navLinksWrapper');
        if (wrapper && typeof ResizeObserver !== 'undefined') {
            this._navResizeObserver = new ResizeObserver(() => scheduleReflow());
            this._navResizeObserver.observe(wrapper);
        }

        if (typeof window !== 'undefined') {
            this._boundWindowResize = () => scheduleReflow();
            window.addEventListener('resize', this._boundWindowResize);
        }
    }

    private reflowResponsiveNavLinks(): void {
        const wrapper = this.querySelector('#navLinksWrapper') as HTMLElement | null;
        const navLinks = this.querySelector('#navLinks') as HTMLElement | null;
        const moreWrapper = this.querySelector('#navMoreWrapper') as HTMLElement | null;
        const moreBtn = this.querySelector('#navMoreBtn') as HTMLElement | null;
        const moreCount = this.querySelector('#navMoreCount') as HTMLElement | null;
        const moreMenu = this.querySelector('#navMoreMenu') as HTMLElement | null;

        if (!wrapper || !navLinks || !moreWrapper || !moreBtn || !moreMenu) return;
        const linkEls = Array.from(navLinks.querySelectorAll('a[data-nav-link]')) as HTMLElement[];
        if (linkEls.length === 0) {
            moreWrapper.classList.add('hidden');
            moreMenu.classList.add('hidden');
            moreBtn.setAttribute('aria-expanded', 'false');
            return;
        }

        const containerWidth = wrapper.getBoundingClientRect().width;
        // Skip measurement while wrapper is display:none (< lg breakpoint)
        if (containerWidth <= 0) return;

        // Temporarily unhide all inline links to measure natural widths at current font size
        linkEls.forEach((el) => el.classList.remove('hidden'));
        const itemWidths = linkEls.map((el) => Math.ceil(el.getBoundingClientRect().width));

        const wasMoreHidden = moreWrapper.classList.contains('hidden');
        if (wasMoreHidden) moreWrapper.classList.remove('hidden');
        const measuredMoreWidth = Math.ceil(moreWrapper.getBoundingClientRect().width) || 92;
        if (wasMoreHidden) moreWrapper.classList.add('hidden');

        const visibleCount = computeVisibleNavLinkCount(containerWidth, itemWidths, measuredMoreWidth, 4);
        const overflowIndices: number[] = [];

        linkEls.forEach((el, idx) => {
            if (idx < visibleCount) {
                el.classList.remove('hidden');
            } else {
                el.classList.add('hidden');
                overflowIndices.push(idx);
            }
        });

        if (overflowIndices.length === 0) {
            moreWrapper.classList.add('hidden');
            moreMenu.classList.add('hidden');
            moreBtn.setAttribute('aria-expanded', 'false');
            return;
        }

        const currentPath = window.location.pathname;
        let hasActiveInOverflow = false;
        moreMenu.innerHTML = overflowIndices
            .map((idx) => {
                const link = this._roleLinks[idx];
                if (!link) return '';
                const active = currentPath.includes(link.href);
                if (active) hasActiveInOverflow = true;
                return `
                    <a href="${escapeUiHtml(link.href)}" class="flex items-center gap-3 px-4 py-2.5 text-sm font-bold transition-colors ${active ? 'bg-blue-50 text-blue-600' : 'text-gray-600 hover:bg-gray-50 hover:text-blue-600'}">
                        <i class="fa-solid ${escapeUiHtml(link.icon)} w-4 text-center text-xs opacity-75"></i>
                        <span class="truncate">${escapeUiHtml(link.label)}</span>
                    </a>
                `;
            })
            .join('');

        if (moreCount) moreCount.textContent = String(overflowIndices.length);
        moreBtn.className = `flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs xl:text-sm font-bold transition whitespace-nowrap ${
            hasActiveInOverflow
                ? 'bg-blue-50 text-blue-600'
                : 'text-gray-600 hover:text-blue-600 hover:bg-gray-50'
        }`;
        moreWrapper.classList.remove('hidden');
    }

    private setupEventListeners(): void {
        this.querySelector('#navTitle')?.addEventListener('click', () => window.location.href = '/');
        
        const toggleBtn = this.querySelector('#mobileMenuToggle');
        const closeBtn = this.querySelector('#closeMobileMenu');
        const overlay = this.querySelector('#mobileMenuOverlay');
        const logoutBtn = this.querySelector('#logoutBtn');
        const mobileLogoutBtn = this.querySelector('#mobileLogoutBtn');
        const notificationBellBtn = this.querySelector('#notificationBellBtn');
        const notificationDropdown = this.querySelector('#notificationDropdown');
        const markAllReadBtn = this.querySelector('#markAllReadBtn');
        const tabUnread = this.querySelector('#notifTabUnread');
        const tabAll = this.querySelector('#notifTabAll');
        const navMoreBtn = this.querySelector('#navMoreBtn');
        const navMoreMenu = this.querySelector('#navMoreMenu');

        navMoreBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!navMoreMenu) return;
            const opening = navMoreMenu.classList.contains('hidden');
            navMoreMenu.classList.toggle('hidden', !opening);
            navMoreBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
            if (opening && notificationDropdown && !notificationDropdown.classList.contains('hidden')) {
                notificationDropdown.classList.add('hidden');
                notificationDropdown.classList.remove('flex');
            }
        });

        const setFilterTab = (filter: 'unread' | 'all') => {
            this._notifFilter = filter;
            if (tabUnread && tabAll) {
                if (filter === 'unread') {
                    tabUnread.className = 'px-2 py-0.5 rounded-md bg-white text-blue-600 shadow-sm transition';
                    tabAll.className = 'px-2 py-0.5 rounded-md text-gray-500 hover:text-gray-800 transition';
                } else {
                    tabAll.className = 'px-2 py-0.5 rounded-md bg-white text-blue-600 shadow-sm transition';
                    tabUnread.className = 'px-2 py-0.5 rounded-md text-gray-500 hover:text-gray-800 transition';
                }
            }
            this.loadNotifications();
        };

        tabUnread?.addEventListener('click', (e) => {
            e.stopPropagation();
            setFilterTab('unread');
        });
        tabAll?.addEventListener('click', (e) => {
            e.stopPropagation();
            setFilterTab('all');
        });

        // Toggle Notification Dropdown
        notificationBellBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            notificationDropdown?.classList.toggle('hidden');
            notificationDropdown?.classList.toggle('flex');
            if (!notificationDropdown?.classList.contains('hidden')) {
                this.loadNotifications();
            }
        });

        // Close dropdowns when clicking outside
        document.addEventListener('click', (e) => {
            if (!notificationDropdown?.classList.contains('hidden') && !this.contains(e.target as Node)) {
                notificationDropdown?.classList.add('hidden');
                notificationDropdown?.classList.remove('flex');
            }
            if (navMoreMenu && !navMoreMenu.classList.contains('hidden') && !navMoreMenu.parentElement?.contains(e.target as Node)) {
                navMoreMenu.classList.add('hidden');
                navMoreBtn?.setAttribute('aria-expanded', 'false');
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && navMoreMenu && !navMoreMenu.classList.contains('hidden')) {
                navMoreMenu.classList.add('hidden');
                navMoreBtn?.setAttribute('aria-expanded', 'false');
            }
        });

        markAllReadBtn?.addEventListener('click', async (e) => {
            e.stopPropagation();
            try {
                const res = await fetch('/api/notifications/read-all', { method: 'PATCH' });
                if (res.ok) {
                    const badge = this.querySelector('#notificationBadge');
                    if (badge) badge.classList.add('hidden');
                    document.dispatchEvent(new CustomEvent('notificationsUpdated'));
                }
            } catch (err) {
                console.error('Failed to mark all read', err);
            }
        });

        // Listen for real-time notifications and cross-component updates
        document.addEventListener('newNotification', () => {
            this.loadNotifications();
        });
        document.addEventListener('notificationsUpdated', () => {
            this.loadNotifications();
        });

        const toggleMenu = (open: boolean) => {
            const sidebar = this.querySelector('#mobileSidebar');
            const overlay = this.querySelector('#mobileMenuOverlay');
            if (!sidebar || !overlay) return;

            if (open) {
                overlay.classList.remove('hidden');
                setTimeout(() => overlay.classList.add('opacity-100'), 10);
                sidebar.classList.remove('-translate-x-full');
            } else {
                overlay.classList.remove('opacity-100');
                sidebar.classList.add('-translate-x-full');
                setTimeout(() => overlay.classList.add('hidden'), 300);
            }
            this.mobileMenuOpen = open;
        };

        toggleBtn?.addEventListener('click', () => toggleMenu(true));
        closeBtn?.addEventListener('click', () => toggleMenu(false));
        overlay?.addEventListener('click', () => toggleMenu(false));

        const handleLogout = async () => {
            try {
                const res = await fetch('/api/auth/logout', { method: 'POST' });
                if (res.ok) window.location.href = '/api/auth/login';
            } catch (err) {
                console.error('Logout failed', err);
            }
        };

        logoutBtn?.addEventListener('click', handleLogout);
        mobileLogoutBtn?.addEventListener('click', handleLogout);

        // Profile Modal Trigger
        this.querySelector('#profileTrigger')?.addEventListener('click', () => {
            this.renderProfileModal();
        });
    }

    private async renderProfileModal() {
        // Ensure we have fresh user data
        try {
            const res = await fetch('/api/auth/me');
            if (res.ok) {
                const data = await res.json();
                this._userData = data.user;
            }
        } catch (err) {
            console.error('Failed to refresh user data', err);
        }

        const user = this._userData;
        const modalId = 'profileModal';
        
        // Remove existing modal if any
        document.getElementById(modalId)?.remove();

        const modalHtml = `
            <div id="${modalId}" class="fixed inset-0 bg-black/60 backdrop-blur-sm z-[2000] flex items-center justify-center opacity-0 transition-opacity duration-300">
                <div class="bg-white rounded-[2rem] w-full max-w-2xl shadow-2xl overflow-hidden transform scale-95 transition-all duration-300 flex flex-col max-h-[90vh]">
                    <div class="px-8 py-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                        <div>
                            <h3 class="text-xl font-black text-gray-900 tracking-tight">Update Profile</h3>
                            <p class="text-[10px] text-blue-500 font-black uppercase tracking-widest mt-0.5">User Settings & Preferences</p>
                        </div>
                        <button id="closeProfileModal" class="w-10 h-10 rounded-full hover:bg-red-50 hover:text-red-500 text-gray-400 transition flex items-center justify-center text-2xl font-bold">&times;</button>
                    </div>
                    
                    <div class="flex-1 overflow-y-auto p-8 space-y-8">
                        <!-- Avatar Section -->
                        <div class="flex flex-col items-center gap-6">
                            <div class="relative group">
                                <div class="w-32 h-32 rounded-[2.5rem] bg-blue-50 border-4 border-white shadow-xl overflow-hidden flex items-center justify-center group-hover:shadow-blue-200 transition-all duration-500">
                                    <img id="modalAvatar" src="${escapeUiHtml(user.profilePicture || '')}" class="w-full h-full object-cover ${user.profilePicture ? '' : 'hidden'}">
                                    <i id="modalAvatarPlaceholder" class="fa-solid fa-user text-4xl text-blue-200 ${user.profilePicture ? 'hidden' : ''}"></i>
                                    <div class="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                        <i class="fa-solid fa-camera text-white text-2xl"></i>
                                    </div>
                                    <input type="file" id="avatarInput" class="absolute inset-0 opacity-0 cursor-pointer" accept="image/*">
                                </div>
                                <div id="avatarLoading" class="absolute inset-0 bg-white/80 rounded-[2.5rem] flex items-center justify-center hidden">
                                    <i class="fa-solid fa-circle-notch fa-spin text-blue-600 text-2xl"></i>
                                </div>
                            </div>
                            <div class="flex gap-3">
                                <button id="changeAvatarBtn" class="text-xs font-black text-blue-600 hover:text-blue-700 bg-blue-50 px-4 py-2 rounded-xl transition">Change Photo</button>
                                ${user.profilePicture ? `<button id="removeAvatarBtn" class="text-xs font-black text-red-600 hover:text-red-700 bg-red-50 px-4 py-2 rounded-xl transition">Remove</button>` : ''}
                            </div>
                        </div>

                        <!-- Info Form -->
                        <form id="profileForm" class="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div class="md:col-span-2">
                                <label class="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Full Name</label>
                                <input type="text" name="name" value="${escapeUiHtml(user.name || '')}" class="w-full px-5 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition font-bold" required>
                            </div>

                            <div>
                                <label class="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Phone Number</label>
                                <input type="text" name="phoneNumber" value="${escapeUiHtml(user.phoneNumber || '')}" class="w-full px-5 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition font-bold" required>
                            </div>

                            <div>
                                <div class="flex items-center justify-between mb-2 ml-1">
                                    <label class="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Email Address</label>
                                    <a href="/api/auth/change-email" class="text-[10px] font-black text-blue-600 hover:underline uppercase tracking-wider">Change Email</a>
                                </div>
                                <input type="email" value="${escapeUiHtml(user.email || '')}" class="w-full px-5 py-3.5 bg-gray-100 border border-gray-100 rounded-2xl text-gray-400 font-bold outline-none cursor-not-allowed" disabled>
                            </div>

                            <div class="md:col-span-2">
                                <label class="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Address</label>
                                <textarea name="address" rows="2" class="w-full px-5 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition font-bold resize-none">${escapeUiHtml(user.address || '')}</textarea>
                            </div>

                            <div>
                                <label class="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Date of Birth</label>
                                <input type="date" name="dateOfBirth" value="${user.dateOfBirth ? new Date(user.dateOfBirth).toISOString().split('T')[0] : ''}" class="w-full px-5 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition font-bold">
                            </div>

                            <div>
                                <label class="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Gender</label>
                                <select name="gender" class="w-full px-5 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition font-bold">
                                    <option value="">Select Gender</option>
                                    <option value="male" ${user.gender === 'male' ? 'selected' : ''}>Male</option>
                                    <option value="female" ${user.gender === 'female' ? 'selected' : ''}>Female</option>
                                    <option value="other" ${user.gender === 'other' ? 'selected' : ''}>Other</option>
                                </select>
                            </div>

                            <!-- Role Specific Fields -->
                            ${user.role === 'teacher' ? `
                                <div class="md:col-span-2">
                                    <label class="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Qualifications (Comma separated)</label>
                                    <input type="text" name="qualification" value="${escapeUiHtml((user.qualification || []).join(', '))}" class="w-full px-5 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition font-bold" placeholder="e.g. M.Phil, PhD">
                                </div>
                            ` : ''}

                            ${user.role === 'student' ? `
                                <div class="md:col-span-2 bg-gray-50 p-6 rounded-[2rem] space-y-4">
                                    <h4 class="text-xs font-black text-gray-900 uppercase tracking-widest">Emergency Contact</h4>
                                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label class="block text-[8px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Contact Name</label>
                                            <input type="text" name="emergencyContact_name" value="${escapeUiHtml(user.emergencyContact?.name || '')}" class="w-full px-4 py-2.5 bg-white border border-gray-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition font-bold text-sm">
                                        </div>
                                        <div>
                                            <label class="block text-[8px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Contact Phone</label>
                                            <input type="text" name="emergencyContact_phoneNumber" value="${escapeUiHtml(user.emergencyContact?.phoneNumber || '')}" class="w-full px-4 py-2.5 bg-white border border-gray-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition font-bold text-sm">
                                        </div>
                                    </div>
                                </div>
                            ` : ''}

                            <!-- Notification Preferences -->
                            <div class="md:col-span-2 bg-blue-50/60 border border-blue-100 p-6 rounded-[2rem] space-y-3">
                                <div>
                                    <h4 class="text-xs font-black text-gray-900 uppercase tracking-widest">Notification Preferences</h4>
                                    <p class="text-[11px] text-gray-500 mt-0.5">Choose how you receive portal alerts for attendance, grades, fees, notices, and messages.</p>
                                </div>
                                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                    <label class="flex items-center gap-3 bg-white px-4 py-3 rounded-xl border border-gray-100 cursor-pointer">
                                        <input type="checkbox" id="prefEmail" class="w-4 h-4 text-blue-600 rounded focus:ring-blue-500" ${user.notificationPrefs?.email !== false ? 'checked' : ''}>
                                        <div>
                                            <div class="text-xs font-bold text-gray-800">Email Alerts</div>
                                            <div class="text-[10px] text-gray-400">Receive important portal emails</div>
                                        </div>
                                    </label>
                                    <label class="flex items-center gap-3 bg-white px-4 py-3 rounded-xl border border-gray-100 cursor-pointer">
                                        <input type="checkbox" id="prefInApp" class="w-4 h-4 text-blue-600 rounded focus:ring-blue-500" ${user.notificationPrefs?.inApp !== false ? 'checked' : ''}>
                                        <div>
                                            <div class="text-xs font-bold text-gray-800">In-App Notifications</div>
                                            <div class="text-[10px] text-gray-400">Show alerts in the bell menu</div>
                                        </div>
                                    </label>
                                </div>
                            </div>
                        </form>
                    </div>

                    <div class="px-8 py-6 bg-gray-50/50 border-t border-gray-100 flex gap-3">
                        <button id="cancelProfileBtn" class="flex-1 py-4 rounded-2xl bg-white border border-gray-100 text-gray-600 font-black text-xs uppercase tracking-widest hover:bg-gray-50 transition active:scale-95">Cancel</button>
                        <button id="saveProfileBtn" class="flex-[2] py-4 rounded-2xl bg-blue-600 text-white font-black text-xs uppercase tracking-widest hover:bg-blue-700 transition shadow-lg shadow-blue-200 active:scale-95">Save Changes</button>
                    </div>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHtml);
        const modal = document.getElementById(modalId)!;
        const modalContent = modal.querySelector('div')!;

        // Animate in
        setTimeout(() => {
            modal.classList.remove('opacity-0');
            modalContent.classList.remove('scale-95');
        }, 10);

        // Listeners
        const close = () => {
            modal.classList.add('opacity-0');
            modalContent.classList.add('scale-95');
            setTimeout(() => modal.remove(), 300);
        };

        modal.querySelector('#closeProfileModal')?.addEventListener('click', close);
        modal.querySelector('#cancelProfileBtn')?.addEventListener('click', close);

        // Avatar Upload
        const avatarInput = modal.querySelector('#avatarInput') as HTMLInputElement;
        const modalAvatar = modal.querySelector('#modalAvatar') as HTMLImageElement;
        const modalPlaceholder = modal.querySelector('#modalAvatarPlaceholder') as HTMLElement;
        const avatarLoading = modal.querySelector('#avatarLoading') as HTMLElement;

        const handleAvatarUpload = async (file: File) => {
            avatarLoading.classList.remove('hidden');
            const formData = new FormData();
            formData.append('file', file);

            try {
                const res = await fetch('/api/auth/profile/avatar', {
                    method: 'POST',
                    body: formData
                });
                if (res.ok) {
                    const data = await res.json();
                    modalAvatar.src = data.profilePicture;
                    modalAvatar.classList.remove('hidden');
                    modalPlaceholder.classList.add('hidden');
                    
                    // Update Navbar Immediately
                    const navAvatar = this.querySelector('#navAvatar') as HTMLImageElement;
                    const navPlaceholder = this.querySelector('#navAvatarPlaceholder') as HTMLElement;
                    if (navAvatar) {
                        navAvatar.src = data.profilePicture;
                        navAvatar.classList.remove('hidden');
                        navPlaceholder.classList.add('hidden');
                    }
                    (window as any).showToast('Profile picture updated!');
                } else {
                    throw new Error('Upload failed');
                }
            } catch (err) {
                (window as any).showToast('Failed to upload image', 'error');
            } finally {
                avatarLoading.classList.add('hidden');
            }
        };

        avatarInput?.addEventListener('change', (e: any) => {
            const file = e.target.files[0];
            if (file) handleAvatarUpload(file);
        });

        modal.querySelector('#removeAvatarBtn')?.addEventListener('click', async () => {
            if (!confirm('Remove profile picture?')) return;
            try {
                const res = await fetch('/api/auth/profile', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ profilePicture: null })
                });
                if (res.ok) {
                    modalAvatar.classList.add('hidden');
                    modalPlaceholder.classList.remove('hidden');
                    const navAvatar = this.querySelector('#navAvatar') as HTMLImageElement;
                    const navPlaceholder = this.querySelector('#navAvatarPlaceholder') as HTMLElement;
                    navAvatar?.classList.add('hidden');
                    navPlaceholder?.classList.remove('hidden');
                    (window as any).showToast('Profile picture removed');
                }
            } catch (err) {
                (window as any).showToast('Failed to remove picture', 'error');
            }
        });

        // Save Form
        modal.querySelector('#saveProfileBtn')?.addEventListener('click', async () => {
            const form = modal.querySelector('#profileForm') as HTMLFormElement;
            const formData = new FormData(form);
            const data: any = {};
            
            formData.forEach((value, key) => {
                if (key.startsWith('emergencyContact_')) {
                    if (!data.emergencyContact) data.emergencyContact = {};
                    data.emergencyContact[key.replace('emergencyContact_', '')] = value;
                } else if (key === 'qualification') {
                    data.qualification = (value as string).split(',').map(s => s.trim()).filter(Boolean);
                } else {
                    data[key] = value;
                }
            });

            const saveBtn = modal.querySelector('#saveProfileBtn') as HTMLButtonElement;
            saveBtn.disabled = true;
            saveBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin mr-2"></i> Saving...';

            const prefEmail = (modal.querySelector('#prefEmail') as HTMLInputElement | null)?.checked ?? true;
            const prefInApp = (modal.querySelector('#prefInApp') as HTMLInputElement | null)?.checked ?? true;

            try {
                const [res, prefRes] = await Promise.all([
                    fetch('/api/auth/profile', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(data)
                    }),
                    fetch('/api/notifications/preferences', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ email: prefEmail, inApp: prefInApp })
                    })
                ]);
                if (res.ok && prefRes.ok) {
                    (window as any).showToast('Profile and notification preferences updated!');
                    const updated = await res.json();
                    const prefData = await prefRes.json();
                    this._userData = { ...updated.user, notificationPrefs: prefData.preferences };
                    this.renderLinks(this._userData);
                    close();
                } else {
                    throw new Error('Update failed');
                }
            } catch (err) {
                (window as any).showToast('Failed to save changes', 'error');
            } finally {
                saveBtn.disabled = false;
                saveBtn.innerHTML = 'Save Changes';
            }
        });
    }

    private async loadNotifications() {
        if (this._loadingNotifs) return;
        this._loadingNotifs = true;
        try {
            const res = await fetch(`/api/notifications?status=${this._notifFilter}`);
            if (!res.ok) throw new Error('Failed to fetch notifications');
            const data = await res.json();
            const notifications: any[] = data.notifications || [];
            const unreadCount: number = typeof data.unreadCount === 'number'
                ? data.unreadCount
                : notifications.filter((n) => !n.readAt).length;
            
            const list = this.querySelector('#notificationList');
            const badge = this.querySelector('#notificationBadge');
            
            if (badge) {
                if (unreadCount > 0) {
                    badge.textContent = unreadCount > 99 ? '99+' : unreadCount.toString();
                    badge.classList.remove('hidden');
                } else {
                    badge.classList.add('hidden');
                }
            }

            if (list) {
                if (notifications.length === 0) {
                    const emptyText = this._notifFilter === 'unread' ? 'No new notifications' : 'No notification history';
                    list.innerHTML = `<div class="text-center text-sm text-gray-500 py-4 italic">${emptyText}</div>`;
                    return;
                }

                list.innerHTML = notifications.map((n: any) => {
                    const isUnread = !n.readAt;
                    return `
                        <div class="p-3 border-b border-gray-50 ${isUnread ? 'bg-blue-50/40 hover:bg-blue-50' : 'hover:bg-gray-50 opacity-75'} cursor-pointer rounded-lg transition group relative" data-id="${escapeUiHtml(n._id)}" data-unread="${isUnread ? '1' : '0'}">
                            <div class="flex justify-between items-start mb-1 pr-5">
                                <h4 class="font-bold text-gray-800 text-sm flex items-center gap-1.5">
                                    ${isUnread ? '<span class="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0"></span>' : ''}
                                    <span>${escapeUiHtml(n.title)}</span>
                                </h4>
                                <span class="text-[10px] text-gray-400 whitespace-nowrap ml-2">${new Date(n.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                            </div>
                            <p class="text-xs text-gray-600 line-clamp-2">${escapeUiHtml(n.content)}</p>
                            <button class="dismiss-notif-btn absolute top-2 right-2 text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition text-sm leading-none px-1" data-dismiss-id="${escapeUiHtml(n._id)}" title="Dismiss">&times;</button>
                        </div>
                    `;
                }).join('');

                // Mark as read on item click
                list.querySelectorAll('[data-id]').forEach(el => {
                    el.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        if (el.getAttribute('data-unread') !== '1') return;
                        const id = el.getAttribute('data-id');
                        try {
                            const readRes = await fetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
                            if (readRes.ok) {
                                document.dispatchEvent(new CustomEvent('notificationsUpdated'));
                            }
                        } catch (err) {
                            console.error(err);
                        }
                    });
                });

                // Dismiss / archive on × button click
                list.querySelectorAll('.dismiss-notif-btn').forEach(btn => {
                    btn.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        const id = btn.getAttribute('data-dismiss-id');
                        try {
                            const delRes = await fetch(`/api/notifications/${id}`, { method: 'DELETE' });
                            if (delRes.ok) {
                                document.dispatchEvent(new CustomEvent('notificationsUpdated'));
                            }
                        } catch (err) {
                            console.error(err);
                        }
                    });
                });
            }
        } catch (error) {
            console.error(error);
        } finally {
            this._loadingNotifs = false;
        }
    }

    renderLinks(user: string | any): void {
        const role = typeof user === 'string' ? user : user.role;
        this._userData = typeof user === 'string' ? { role } : user;
        this.loadNotifications();

        const navLinks = this.querySelector('#navLinks');
        const mobileNavLinks = this.querySelector('#mobileNavLinks');
        const userRoleBadge = this.querySelector('#userRoleBadge');
        const mobileUserRole = this.querySelector('#mobileUserRole');
        const userName = this.querySelector('#userName');
        const mobileUserName = this.querySelector('#mobileUserName');
        
        if (userRoleBadge) userRoleBadge.textContent = role;
        if (mobileUserRole) mobileUserRole.textContent = role;
        const profileTrigger = this.querySelector('#profileTrigger') as HTMLElement | null;
        if (typeof user === 'object' && user.name) {
            if (userName) userName.textContent = user.name;
            if (mobileUserName) mobileUserName.textContent = user.name;
            if (profileTrigger) profileTrigger.title = `${user.name} (${role})`;
        }

        // Update Avatar in Navbar
        const navAvatar = this.querySelector('#navAvatar') as HTMLImageElement;
        const navPlaceholder = this.querySelector('#navAvatarPlaceholder') as HTMLElement;
        if (navAvatar) {
            if (user.profilePicture) {
                navAvatar.src = user.profilePicture;
                navAvatar.classList.remove('hidden');
                navPlaceholder.classList.add('hidden');
            } else {
                navAvatar.classList.add('hidden');
                navPlaceholder.classList.remove('hidden');
            }
        }

        if (!navLinks && !mobileNavLinks) return;

        const links: Record<string, { label: string, href: string, icon: string }[]> = {
            admin: [
                { label: 'Dashboard', href: '/protected/admin/index.html', icon: 'fa-chart-pie' },
                { label: 'Notices', href: '/protected/admin/notices.html', icon: 'fa-bullhorn' },
                { label: 'Students', href: '/protected/admin/students.html', icon: 'fa-users' },
                { label: 'Parents', href: '/protected/admin/parents.html', icon: 'fa-children' },
                { label: 'Teachers', href: '/protected/admin/teachers.html', icon: 'fa-chalkboard-user' },
                { label: 'Departments', href: '/protected/admin/departments.html', icon: 'fa-sitemap' },
                { label: 'Classes', href: '/protected/admin/classes.html', icon: 'fa-school' },
                { label: 'Courses', href: '/protected/admin/courses.html', icon: 'fa-book' },
                { label: 'Enrollment', href: '/protected/admin/enrollment-requests.html', icon: 'fa-file-signature' },
                { label: 'Staff Attendance', href: '/protected/admin/teacher-attendance.html', icon: 'fa-user-clock' },
                { label: 'Student Attendance', href: '/protected/admin/student-attendance.html', icon: 'fa-calendar-check' },
                { label: 'Fees', href: '/protected/admin/fees.html', icon: 'fa-file-invoice-dollar' },
                { label: 'Messages', href: '/protected/messages.html', icon: 'fa-comments' }
            ],
            teacher: [
                { label: 'Dashboard', href: '/protected/index.html', icon: 'fa-house' },
                { label: 'Notices', href: '/protected/teacher/notices.html', icon: 'fa-bullhorn' },
                { label: 'Attendance', href: '/protected/teacher/attendance.html', icon: 'fa-calendar-day' },
                { label: 'Assignments', href: '/protected/teacher/assignments.html', icon: 'fa-clipboard-list' },
                { label: 'Curriculum', href: '/protected/teacher/curriculum.html', icon: 'fa-layer-group' },
                { label: 'Results', href: '/protected/teacher/results.html', icon: 'fa-square-poll-vertical' },
                { label: 'Stopwatch', href: '/protected/teacher/stopwatch.html', icon: 'fa-stopwatch' },
                { label: 'Reviews', href: '/protected/teacher/reviews.html', icon: 'fa-star' },
                { label: 'Inventory', href: '/protected/staff/index.html', icon: 'fa-boxes-stacked' }
            ],
            student: [
                { label: 'Dashboard', href: '/protected/index.html', icon: 'fa-house' },
                { label: 'Attendance', href: '/protected/student/registration-attendance.html', icon: 'fa-user-check' },
                { label: 'Roadmap', href: '/protected/student/curriculum.html', icon: 'fa-map-location-dot' },
                { label: 'Fees', href: '/protected/student/vouchers.html', icon: 'fa-money-bill-wave' },
                { label: 'Results', href: '/protected/student/results.html', icon: 'fa-graduation-cap' },
                { label: 'Profile', href: '/protected/student/details.html', icon: 'fa-user-gear' },
                { label: 'Assignments', href: '/protected/student/assignments.html', icon: 'fa-file-lines' },
                { label: 'Quizzes', href: '/protected/student/quizzes.html', icon: 'fa-bolt' },
                { label: 'Resources', href: '/protected/student/course-files.html', icon: 'fa-folder-open' },
                { label: 'Notices', href: '/protected/student/notices.html', icon: 'fa-bullhorn' },
                { label: 'Messages', href: '/protected/messages.html', icon: 'fa-comments' }
            ],
            parent: [
                { label: 'Dashboard', href: '/protected/index.html', icon: 'fa-house' },
                { label: 'Children', href: '/protected/parent/index.html', icon: 'fa-children' },
                { label: 'Results', href: '/protected/parent/results.html', icon: 'fa-award' },
                { label: 'Attendance', href: '/protected/parent/attendance.html', icon: 'fa-clock-rotate-left' },
                { label: 'Payments', href: '/protected/parent/fees.html', icon: 'fa-credit-card' },
                { label: 'Notice Board', href: '/protected/parent/notices.html', icon: 'fa-bullhorn' },
                { label: 'Messages', href: '/protected/messages.html', icon: 'fa-comments' }
            ]
        };

        const roleLinks = links[role] || [];
        this._roleLinks = roleLinks;
        const currentPath = window.location.pathname;

        if (navLinks) {
            navLinks.innerHTML = roleLinks.map(link => {
                const active = currentPath.includes(link.href);
                return `
                    <a data-nav-link href="${escapeUiHtml(link.href)}" class="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 xl:px-3 xl:py-2 rounded-xl text-xs xl:text-sm font-bold transition-all duration-200 
                        ${active ? 'bg-blue-50 text-blue-600' : 'text-gray-500 hover:text-blue-600 hover:bg-gray-50'}">
                        <i class="fa-solid ${escapeUiHtml(link.icon)} text-[11px] xl:text-xs opacity-75"></i>
                        <span class="whitespace-nowrap">${escapeUiHtml(link.label)}</span>
                    </a>
                `;
            }).join('');

            // Reflow immediately and once layout settles to match exact laptop/desktop width
            this.reflowResponsiveNavLinks();
            if (typeof requestAnimationFrame !== 'undefined') {
                requestAnimationFrame(() => this.reflowResponsiveNavLinks());
            }
        }

        if (mobileNavLinks) {
            mobileNavLinks.innerHTML = roleLinks.map(link => {
                const active = currentPath.includes(link.href);
                return `
                    <a href="${link.href}" class="flex items-center gap-4 px-6 py-4 rounded-2xl text-base font-bold transition-all
                        ${active ? 'bg-blue-600 text-white shadow-lg shadow-blue-200' : 'text-gray-500 hover:bg-gray-50 hover:text-blue-600'}">
                        <div class="w-8 flex justify-center">
                            <i class="fa-solid ${link.icon} text-xl"></i>
                        </div>
                        <span>${link.label}</span>
                    </a>
                `;
            }).join('');
        }
    }
}

class UICard extends HTMLElement {
    static get observedAttributes() {
        return ['value'];
    }

    attributeChangedCallback(name: string, oldValue: string, newValue: string) {
        if (name === 'value' && oldValue !== newValue) {
            this.render();
        }
    }

    connectedCallback(): void {
        this.render();
    }

    render(): void {
        const title = this.getAttribute('title') || '';
        const value = this.getAttribute('value') || '';
        const color = this.getAttribute('color') || 'blue';
        
        const borderColors: Record<string, string> = {
            blue: 'border-blue-500',
            green: 'border-green-500',
            purple: 'border-purple-500',
            orange: 'border-orange-500',
            red: 'border-red-500',
            indigo: 'border-indigo-500',
            pink: 'border-pink-500',
            yellow: 'border-yellow-500'
        };

        this.innerHTML = `
            <div class="bg-white p-6 rounded-xl shadow-sm border-l-4 ${borderColors[color] || 'border-blue-500'} h-full transition transform hover:scale-[1.02]">
                <h3 class="text-lg font-bold text-gray-700">${escapeUiHtml(title)}</h3>
                <p class="text-3xl font-bold mt-2 text-gray-900">${escapeUiHtml(value)}</p>
            </div>
        `;
    }
}

class UISpinner extends HTMLElement {
    connectedCallback(): void {
        const text = this.getAttribute('text') || 'Loading...';
        this.innerHTML = `
            <div class="flex flex-col items-center justify-center py-20 w-full">
                <div class="animate-spin rounded-full h-12 w-12 border-4 border-blue-100 border-t-blue-600"></div>
                <p class="mt-4 text-gray-400 font-bold text-sm tracking-widest uppercase">${escapeUiHtml(text)}</p>
            </div>
        `;
    }
}

if (!customElements.get('ui-navbar')) customElements.define('ui-navbar', UINavbar);

/**
 * Public Navbar for Login, Signup, and Info Center
 */
class UIPublicNavbar extends HTMLElement {
    connectedCallback(): void {
        const safeTitle = escapeUiHtml(this.getAttribute('title') || 'MIFL');
        this.innerHTML = `
            <nav class="bg-white shadow-sm border-b border-gray-100 sticky top-0 z-[1000] w-full">
                <div class="w-full max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10">
                    <div class="flex justify-between h-16 items-center gap-4">
                        <div class="flex items-center gap-4 lg:gap-8 min-w-0">
                            <a href="/" class="text-xl sm:text-2xl font-bold text-blue-600 flex items-center gap-2 shrink-0">
                                <i class="fa-solid fa-graduation-cap"></i>
                                <span class="truncate">${safeTitle}</span>
                            </a>
                            <div class="hidden md:flex items-center space-x-4">
                                <a href="/unprotected/information_center/information-center.html" class="text-gray-600 hover:text-blue-600 font-medium text-sm lg:text-base transition flex items-center gap-2 whitespace-nowrap">
                                    <i class="fa-solid fa-circle-info"></i> Information Center
                                </a>
                            </div>
                        </div>
                        <div class="flex items-center gap-2 sm:gap-4 shrink-0">
                            <a href="/api/auth/login" class="text-gray-600 hover:text-blue-600 font-bold text-xs sm:text-sm transition whitespace-nowrap px-2 py-1">Sign In</a>
                            <a href="/api/auth/signup" class="bg-blue-600 text-white px-3.5 sm:px-5 py-2 rounded-xl font-bold text-xs sm:text-sm hover:bg-blue-700 transition shadow-lg shadow-blue-100 whitespace-nowrap">Get Started</a>
                        </div>
                    </div>
                </div>
            </nav>
        `;
    }
}

if (!customElements.get('ui-public-navbar')) customElements.define('ui-public-navbar', UIPublicNavbar);

if (!customElements.get('ui-card')) customElements.define('ui-card', UICard);
if (!customElements.get('ui-spinner')) customElements.define('ui-spinner', UISpinner);

/**
 * Toast Notification System
 */
class UIToastContainer extends HTMLElement {
    connectedCallback() {
        this.className = "fixed bottom-5 right-5 z-[9999] flex flex-col gap-3 pointer-events-none";
        this.id = "toast-container";
    }
}

if (!customElements.get('ui-toast-container')) customElements.define('ui-toast-container', UIToastContainer);

// Ensure container exists
if (!document.getElementById('toast-container')) {
    document.body.appendChild(document.createElement('ui-toast-container'));
}

export const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    const colors = {
        success: 'bg-green-600',
        error: 'bg-red-600',
        info: 'bg-blue-600'
    };

    toast.className = `${colors[type] || colors.info} text-white px-6 py-3 rounded-lg shadow-2xl transform translate-y-10 opacity-0 transition-all duration-300 pointer-events-auto flex items-center min-w-[300px]`;

    const icon = type === 'success' ? 'circle-check' : type === 'error' ? 'circle-xmark' : 'circle-info';

    // Pure DOM construction with textContent prevents stored/reflected XSS from user-controlled messages (e.g. login names)
    const iconEl = document.createElement('i');
    iconEl.className = `fa-solid fa-${icon} mr-3 text-lg`;

    const msgEl = document.createElement('span');
    msgEl.className = 'flex-1 font-medium whitespace-pre-line';
    msgEl.textContent = String(message ?? '');

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ml-4 hover:opacity-70';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = '\u00d7';

    toast.appendChild(iconEl);
    toast.appendChild(msgEl);
    toast.appendChild(closeBtn);

    container.appendChild(toast);

    // Animate in
    setTimeout(() => {
        toast.classList.remove('translate-y-10', 'opacity-0');
    }, 10);

    const remove = () => {
        toast.classList.add('opacity-0', 'translate-x-10');
        setTimeout(() => toast.remove(), 300);
    };

    closeBtn.addEventListener('click', remove);
    setTimeout(remove, 5000);
};

// Make it globally accessible for non-module scripts if needed
(window as any).showToast = showToast;

/**
 * Socket.IO Initialization & Polling Fallback
 */
let socket: any = null;
let syncInterval: any = null;
let lastSyncTimestamp: string = new Date().toISOString();

export const initSocket = async (user: any) => {
    if (socket && socket.connected) return socket;

    console.log('[Socket] Initializing real-time connection...');

    // 1. Try Socket.IO First
    if (typeof (window as any).io === 'undefined') {
        await new Promise<void>((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdn.socket.io/4.8.3/socket.io.min.js';
            script.onload = () => resolve();
            script.onerror = () => reject(new Error('Failed to load Socket.IO script'));
            document.head.appendChild(script);
        });
    }

    const io = (window as any).io;
    
    // Configure socket with credentials and timeout for connection
    socket = io({
        withCredentials: true,
        reconnectionAttempts: 2,
        timeout: 3000,
        transports: ['websocket', 'polling']
    });

    const indicator = document.getElementById('connectionStatus');
    const updateStatus = (mode: 'socket' | 'polling' | 'disconnected') => {
        if (!indicator) return;
        indicator.style.display = 'block';
        if (mode === 'socket') {
            indicator.style.backgroundColor = '#22c55e'; // green
            indicator.title = 'Real-time: Connected (Socket.IO)';
        } else if (mode === 'polling') {
            indicator.style.backgroundColor = '#eab308'; // yellow
            indicator.title = 'Real-time: Connected (Polling Fallback)';
        } else {
            indicator.style.backgroundColor = '#ef4444'; // red
            indicator.title = 'Real-time: Disconnected';
        }
    };

    // Helper for REST fallback sending
    const sendViaRest = async (data: any) => {
        console.log('[Sync Fallback] Attempting to send message via REST...', data);
        try {
            const res = await fetch('/api/chat/messages', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    sender: data.sender,
                    receiver: data.receiver,
                    groupId: data.groupId,
                    content: data.content,
                    attachments: data.attachments || []
                })
            });
            if (res.ok) {
                const { message } = await res.json();
                console.log('[Sync Fallback] Message sent successfully via REST:', message._id);
                // Dispatch locally so the sender sees their own message immediately
                document.dispatchEvent(new CustomEvent('newMessage', { detail: message }));
                return true;
            } else {
                const err = await res.json();
                console.error('[Sync Fallback] API error:', err);
                showToast(err.message || 'Failed to send message', 'error');
            }
        } catch (e) {
            console.error('[Sync Fallback] REST network error:', e);
            showToast('Connection error, try again.', 'error');
        }
        return false;
    };

    // Socket Success
    socket.on('connect', () => {
        console.log('[Socket] Connected successfully');
        updateStatus('socket');
        if (syncInterval) {
            clearTimeout(syncInterval);
            syncInterval = null;
        }
        
        if (user._id) socket.emit('join', user._id);
        if (user.role) socket.emit('joinRole', user.role);
    });

    // Socket Failure - Trigger Polling Fallback
    socket.on('connect_error', (err: any) => {
        if (!syncInterval) {
            console.warn('[Socket] Connection failed, switching to Polling Fallback:', err.message);
            
            // Stop socket retries to clean up console
            socket.close();
            socket.connected = false;

            // Override emit for this instance (Vercel serverless REST fallback)
            socket.emit = (event: string, data: any) => {
                if (event === 'sendMessage') {
                    sendViaRest(data);
                } else if (event === 'messagesRead') {
                    fetch('/api/chat/messages/read', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            messageIds: data?.messageIds,
                            groupId: data?.groupId,
                            partnerId: data?.partnerId,
                        })
                    }).catch((e) => console.error('[Sync Fallback] messagesRead error:', e));
                } else if (event !== 'typing' && event !== 'stopTyping') {
                    console.log(`[Sync Fallback] Event "${event}" ignored.`);
                }
            };

            startPollingFallback(user, updateStatus);
        }
    });

    socket.on('disconnect', () => {
        console.warn('[Socket] Disconnected');
        updateStatus('disconnected');
    });

    // Unified Event Listeners (Same for Sockets and Polling)
    socket.on('notification', (data: any) => {
        const title = String(data?.title || 'Notification');
        const content = String(data?.content || data?.message || '');
        showToast(content ? `${title}\n${content}` : title, 'info');
        document.dispatchEvent(new CustomEvent('newNotification', { detail: data }));
    });
    socket.on('receiveMessage', (message: any) => {
        showToast('New message received!', 'info');
        document.dispatchEvent(new CustomEvent('newMessage', { detail: message }));
    });

    return socket;
};

const startPollingFallback = (user: any, updateStatus: Function) => {
    if (syncInterval) return; // Already polling
    
    updateStatus('polling');
    console.log('[Sync] Polling engine started');
    let tickCount = 0;

    const sync = async () => {
        tickCount += 1;
        try {
            const res = await fetch(`/api/chat/sync?since=${lastSyncTimestamp}`);
            if (res.ok) {
                const data = await res.json();
                lastSyncTimestamp = data.timestamp;
                
                // Dispatch messages
                if (data.newMessages && data.newMessages.length > 0) {
                    data.newMessages.forEach((msg: any) => {
                        document.dispatchEvent(new CustomEvent('newMessage', { detail: msg }));
                        // Also trigger a toast if not on the messages page
                        if (!window.location.pathname.includes('messages.html')) {
                            showToast(`New message from ${msg.sender?.name || 'Someone'}`, 'info');
                        }
                    });
                }
            }

            // Refresh notification badges & dashboard feeds every ~30s on serverless polling mode
            if (tickCount % 6 === 0) {
                document.dispatchEvent(new CustomEvent('notificationsUpdated'));
            }
        } catch (err) {
            console.error('[Sync] Polling error:', err);
        } finally {
            // Schedule next sync
            syncInterval = setTimeout(sync, 5000);
        }
    };

    // Start the first sync
    syncInterval = setTimeout(sync, 1000);
};

(window as any).initSocket = initSocket;

/**
 * ADMIN PORTAL TABLE PRINT EXPORT ENGINE
 * Automatically attaches an "Export / Print" button above every table on /protected/admin/*
 * and prints clean, executive-ready HTML via a hidden same-origin iframe (popup-blocker safe).
 */

export interface PrintableTableData {
    headers: string[];
    rows: string[][];
}

function extractCleanCellText(cell: HTMLElement): string {
    // Handle cells whose primary value is an inline <select> (e.g. legacy batch selector)
    const selects = cell.querySelectorAll ? Array.from(cell.querySelectorAll('select')) : [];
    const clone = cell.cloneNode(true) as HTMLElement;

    if (clone.querySelectorAll) {
        // Remove screen-reader-only / hidden elements and interactive icon-only buttons
        clone.querySelectorAll('script, style, [aria-hidden="true"], .hidden, [data-no-print]').forEach((el) => el.remove());

        const cloneSelects = Array.from(clone.querySelectorAll('select'));
        cloneSelects.forEach((sel, idx) => {
            const orig = selects[idx] as HTMLSelectElement | undefined;
            const selectedText = orig && orig.selectedIndex >= 0
                ? (orig.options[orig.selectedIndex]?.text || '').trim()
                : '';
            const span = document.createElement('span');
            span.textContent = selectedText && !/^select\b/i.test(selectedText) ? selectedText : '—';
            sel.replaceWith(span);
        });

        // Replace buttons with their visible text (if meaningful) or remove icon-only action buttons
        clone.querySelectorAll('button').forEach((btn) => {
            const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
            if (!txt) {
                btn.remove();
            } else {
                const span = document.createElement('span');
                span.textContent = txt;
                btn.replaceWith(span);
            }
        });
    }

    const rawText = (clone.innerText ?? clone.textContent ?? '')
        .replace(/\r/g, '')
        .split('\n')
        .map((line) => line.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\n');

    return rawText || '—';
}

export function extractTablePrintData(targetEl: HTMLElement): PrintableTableData {
    // 1. Custom tabular log container ([data-printable-table])
    if (targetEl.hasAttribute('data-printable-table')) {
        const colAttr = targetEl.getAttribute('data-print-columns') || '';
        const headers = colAttr
            .split(',')
            .map((h) => h.trim())
            .filter(Boolean);
        const rowEls = Array.from(targetEl.querySelectorAll('[data-print-row]')) as HTMLElement[];
        const rows = rowEls.map((rowEl) => {
            const cells = Array.from(rowEl.querySelectorAll('[data-print-cell]')) as HTMLElement[];
            return cells.map((c) => {
                const explicit = c.getAttribute('data-print-value');
                return explicit !== null ? explicit.trim() || '—' : extractCleanCellText(c);
            });
        });
        return { headers, rows };
    }

    // 2. Standard HTML <table>
    const headerCells = Array.from(targetEl.querySelectorAll('thead th')) as HTMLElement[];
    const excludedIndices = new Set<number>();
    const headers: string[] = [];

    headerCells.forEach((th, index) => {
        const label = (th.textContent || '').replace(/\s+/g, ' ').trim();
        if (/^actions?$/i.test(label) || th.hasAttribute('data-no-print')) {
            excludedIndices.add(index);
        } else {
            headers.push(label || `Column ${index + 1}`);
        }
    });

    const bodyRows = Array.from(targetEl.querySelectorAll('tbody tr')) as HTMLElement[];
    const rows: string[][] = [];

    bodyRows.forEach((tr) => {
        if (tr.classList?.contains('hidden')) return;
        const cells = Array.from(tr.querySelectorAll('td, th')) as HTMLElement[];
        if (cells.length === 0) return;

        // Skip full-width loading / empty / error placeholder rows (single cell with colspan > 1)
        const firstCell = cells[0];
        if (cells.length === 1 && firstCell && Number(firstCell.getAttribute('colspan') || 1) > 1) {
            return;
        }

        const rowValues: string[] = [];
        cells.forEach((cell, idx) => {
            if (excludedIndices.has(idx) || cell.hasAttribute('data-no-print')) return;
            rowValues.push(extractCleanCellText(cell));
        });

        if (rowValues.length > 0) {
            rows.push(rowValues);
        }
    });

    return { headers, rows };
}

export function buildPrintableTableHtml(
    title: string,
    headers: string[],
    rows: string[][],
    metaLines: string[] = []
): string {
    const safeTitle = escapeUiHtml(title || 'Admin Report');
    const generatedAt = escapeUiHtml(
        new Date().toLocaleString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        })
    );

    const metaHtml = [
        `Generated: ${generatedAt}`,
        `Records: ${rows.length}`,
        ...metaLines.filter(Boolean).map((m) => escapeUiHtml(m)),
    ]
        .map((item) => `<span>${item}</span>`)
        .join('<span class="sep">&bull;</span>');

    const headerHtml = headers
        .map((h) => `<th>${escapeUiHtml(h)}</th>`)
        .join('');

    const bodyHtml = rows
        .map(
            (row, idx) =>
                `<tr class="${idx % 2 === 1 ? 'alt' : ''}">` +
                row
                    .map((cell) => `<td>${escapeUiHtml(cell).replace(/\n/g, '<br>')}</td>`)
                    .join('') +
                '</tr>'
        )
        .join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>${safeTitle} - MIFL Print Export</title>
    <style>
        @page { size: auto; margin: 12mm; }
        * { box-sizing: border-box; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
            color: #111827;
            margin: 0;
            padding: 0;
            font-size: 11px;
            line-height: 1.45;
        }
        .header {
            border-bottom: 2px solid #1e3a8a;
            padding-bottom: 10px;
            margin-bottom: 14px;
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            gap: 16px;
        }
        .brand {
            font-size: 10px;
            font-weight: 800;
            letter-spacing: 0.08em;
            text-transform: uppercase;
            color: #1d4ed8;
            margin-bottom: 3px;
        }
        h1 {
            margin: 0;
            font-size: 18px;
            font-weight: 800;
            color: #0f172a;
        }
        .meta {
            font-size: 10px;
            color: #475569;
            margin-top: 6px;
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            align-items: center;
        }
        .meta .sep { color: #cbd5e1; }
        table {
            width: 100%;
            border-collapse: collapse;
            table-layout: auto;
        }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; break-inside: avoid; }
        th {
            background: #f1f5f9;
            color: #334155;
            font-size: 9.5px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            text-align: left;
            padding: 7px 8px;
            border: 1px solid #cbd5e1;
        }
        td {
            padding: 6px 8px;
            border: 1px solid #e2e8f0;
            vertical-align: top;
            word-break: break-word;
        }
        tr.alt td { background: #f8fafc; }
        .footer {
            margin-top: 14px;
            padding-top: 8px;
            border-top: 1px solid #e2e8f0;
            font-size: 9.5px;
            color: #64748b;
            display: flex;
            justify-content: space-between;
        }
    </style>
</head>
<body>
    <div class="header">
        <div>
            <div class="brand">The Memon Institute of Future Learning (MIFL) &mdash; Admin Portal</div>
            <h1>${safeTitle}</h1>
            <div class="meta">${metaHtml}</div>
        </div>
    </div>
    <table>
        <thead><tr>${headerHtml}</tr></thead>
        <tbody>${bodyHtml}</tbody>
    </table>
    <div class="footer">
        <span>MIFL Official Administrative Export</span>
        <span>Printed on ${generatedAt}</span>
    </div>
</body>
</html>`;
}

function resolveTableTitle(targetEl: HTMLElement): string {
    const explicit = targetEl.getAttribute('data-print-title') || targetEl.getAttribute('data-printable-table');
    if (explicit && explicit.trim()) return explicit.trim();

    const heading = document.querySelector('main h2, main h1');
    if (heading && heading.textContent?.trim()) return heading.textContent.trim();

    const navTitle = document.querySelector('ui-navbar')?.getAttribute('title');
    if (navTitle && navTitle.trim()) return navTitle.trim();

    return document.title.replace(/\s*-\s*(MIFL|Admin).*$/i, '').trim() || 'Admin Table Export';
}

function collectActivePageMeta(): string[] {
    const meta: string[] = [];
    const dateInput = document.getElementById('dateSelect') as HTMLInputElement | null;
    if (dateInput?.value) meta.push(`Date: ${dateInput.value}`);

    const searchInput = document.getElementById('searchInput') as HTMLInputElement | null;
    if (searchInput?.value?.trim()) meta.push(`Search: "${searchInput.value.trim()}"`);

    const selects = Array.from(document.querySelectorAll('main select')) as HTMLSelectElement[];
    selects.forEach((sel) => {
        if (sel.closest('table') || sel.closest('[data-modal-backdrop]')) return;
        if (!sel.value) return;
        const label = sel.options[sel.selectedIndex]?.text?.trim();
        if (label && !/^all\b/i.test(label)) {
            meta.push(`Filter: ${label}`);
        }
    });

    return meta;
}

export function exportTableAsPrint(
    targetEl: HTMLElement,
    options?: { title?: string; metaLines?: string[] }
): boolean {
    if (!targetEl) return false;
    const { headers, rows } = extractTablePrintData(targetEl);

    if (rows.length === 0) {
        showToast('No records available in this table to print', 'info');
        return false;
    }

    const title = options?.title || resolveTableTitle(targetEl);
    const metaLines = options?.metaLines ?? collectActivePageMeta();
    const html = buildPrintableTableHtml(title, headers, rows, metaLines);

    // Hidden same-origin iframe avoids browser popup blockers and keeps CSP clean
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    let cleanedUp = false;
    const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        iframe.remove();
    };

    iframe.onload = () => {
        const win = iframe.contentWindow;
        if (!win) {
            cleanup();
            showToast('Unable to open print preview', 'error');
            return;
        }
        win.addEventListener('afterprint', cleanup, { once: true });
        setTimeout(() => {
            try {
                win.focus();
                win.print();
            } catch (err) {
                console.error('[Print Export] Print failed:', err);
                showToast('Unable to trigger print dialog', 'error');
                cleanup();
            }
        }, 120);
        // Fallback cleanup if browser does not fire afterprint
        setTimeout(cleanup, 60000);
    };

    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (doc) {
        doc.open();
        doc.write(html);
        doc.close();
    } else {
        iframe.srcdoc = html;
    }
    return true;
}

function attachPrintToolbarToTable(targetEl: HTMLElement): void {
    if (targetEl.getAttribute('data-print-enhanced') === 'true') return;
    if (targetEl.hasAttribute('data-no-print-export') || targetEl.closest('[data-no-print-export]')) return;

    targetEl.setAttribute('data-print-enhanced', 'true');

    // Place toolbar cleanly inside the card wrapper (just above overflow-x-auto if present)
    const overflowWrapper = targetEl.parentElement?.classList.contains('overflow-x-auto')
        ? targetEl.parentElement
        : targetEl;
    const host = overflowWrapper.parentElement;
    if (!host) return;

    const toolbar = document.createElement('div');
    toolbar.setAttribute('data-print-toolbar', 'true');
    toolbar.className = 'flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-gray-50/80 border-b border-gray-200 print:hidden';

    const label = document.createElement('div');
    label.className = 'text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-2';
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-table text-gray-400';
    const labelText = document.createElement('span');
    labelText.textContent = resolveTableTitle(targetEl);
    label.appendChild(icon);
    label.appendChild(labelText);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-print-export-btn', 'true');
    btn.className = 'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-slate-800 text-white hover:bg-slate-900 text-xs font-bold shadow-sm transition active:scale-95 cursor-pointer';
    const btnIcon = document.createElement('i');
    btnIcon.className = 'fa-solid fa-print';
    const btnText = document.createElement('span');
    btnText.textContent = 'Export / Print';
    btn.appendChild(btnIcon);
    btn.appendChild(btnText);

    btn.addEventListener('click', () => {
        exportTableAsPrint(targetEl);
    });

    toolbar.appendChild(label);
    toolbar.appendChild(btn);
    host.insertBefore(toolbar, overflowWrapper);
}

export function initAdminTablePrintExports(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (!window.location?.pathname?.startsWith('/protected/admin/')) return;

    const scan = () => {
        const targets = document.querySelectorAll('table, [data-printable-table]');
        targets.forEach((el) => attachPrintToolbarToTable(el as HTMLElement));
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', scan, { once: true });
    } else {
        scan();
    }

    if (typeof MutationObserver !== 'undefined' && document.body) {
        const observer = new MutationObserver(() => scan());
        observer.observe(document.body, { childList: true, subtree: true });
    }
}

(window as any).exportTableAsPrint = exportTableAsPrint;
initAdminTablePrintExports();
