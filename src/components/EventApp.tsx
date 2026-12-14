'use client';

import { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { WifiOff } from 'lucide-react';
import { EmptyState } from './EmptyState';
import { Button } from './Button';
import { ActiveFiltersContext } from './ActiveFiltersContext';
import { describeActiveFilters } from '@/lib/active-filters';
import { useEvents } from '@/hooks/useEvents';
import { useFilters, getDateTimeRangeForConference } from '@/hooks/useFilters';
import { useItinerary } from '@/hooks/useItinerary';
import { usePOIs } from '@/hooks/usePOIs';
import { useFriends } from '@/hooks/useFriends';
import { useFriendsDependentData } from '@/hooks/useFriendsDependentData';
import { useEventReactions } from '@/hooks/useEventReactions';
import { useEventCommentCounts } from '@/hooks/useEventCommentCounts';
import { useViewMode } from '@/hooks/useViewMode';
import { useAuthGatedActions } from '@/hooks/useAuthGatedActions';
import { useConferenceData } from '@/hooks/useConferenceData';
import { useNowMode } from '@/hooks/useNowMode';
import { useOrgs } from '@/hooks/useOrgs';
import { useAdminConfig } from '@/hooks/useAdminConfig';
import { useConferenceTabs } from '@/hooks/useConferenceTabs';
import { useABTest } from '@/hooks/useABTest';
import { useEventCheckIn } from '@/hooks/useEventCheckIn';
import { useAutoCheckIn } from '@/hooks/useAutoCheckIn';
import { useLocationSharing } from '@/hooks/useLocationSharing';
import { deriveVenuePins, excludeFriendsAtVenues } from '@/lib/venue-pins';
import { useFriendCode } from '@/hooks/useFriendCode';
import { useHasOpened } from '@/hooks/useHasOpened';
import { useTheme } from '@/contexts/ThemeContext';
import { ThemeId, THEME_OPTIONS } from '@/lib/themes';
import type { ABTest, ETHDenverEvent } from '@/lib/types';
import { resolveItemVariants, getVisitorId } from '@/lib/ab-testing';
import { Header } from './Header';
import { FilterBar } from './FilterBar';
import { OnboardingBanner } from './OnboardingBanner';
import { ArchiveBanner, type ArchiveNotice } from './ArchiveBanner';
import { ViewToolbar } from './ViewToolbar';
import { ListView } from './ListView';
import { GalleryView } from './GalleryView';
import { TableView } from './TableView';
import { MapViewWrapper } from './MapViewWrapper';
import { Loading } from './Loading';
import { AuthModal } from './AuthModal';
import { SponsorsTicker } from './SponsorsTicker';
import { CheckInFAB } from './CheckInFAB';
import { AutoCheckInToast } from './AutoCheckInToast';
import { STORAGE_KEYS } from '@/lib/storage-keys';
import { trackAuthPrompt, trackRsvpOpen, trackRsvpConfirm, setConferenceProperty } from '@/lib/analytics';
import { getTabConfig } from '@/lib/conferences';
import type { TabConfig } from '@/lib/conferences';
import { extractFeaturedEvents } from '@/lib/featured';
import { passesNowFilter, getConferenceNow, applyFilters, computeTagCounts } from '@/lib/filters';
import { parseTimeToMinutes } from '@/lib/time-parse';
import { parseFilterParams, buildFilterSearch, type UrlFilterState } from '@/lib/url-filters';
import { conferenceTimeZoneLabel } from '@/lib/timezone-label';
import { distanceMeters } from '@/lib/geo';
import { useAuth } from '@/contexts/AuthContext';
import { useRsvp } from '@/hooks/useRsvp';
import { useProfile } from '@/hooks/useProfile';

// Conditionally-shown modals are code-split and only mounted on first open
// (see useHasOpened) so their chunks aren't fetched on initial load.
// AuthModal stays static: its module also exports UserMenu, which Header imports.
const SubmitEventModal = dynamic(
  () => import('./SubmitEventModal').then((mod) => ({ default: mod.SubmitEventModal })),
  { ssr: false }
);
const FriendsPanel = dynamic(
  () => import('./FriendsPanel').then((mod) => ({ default: mod.FriendsPanel })),
  { ssr: false }
);
const OnboardingWizard = dynamic(
  () => import('./OnboardingWizard').then((mod) => ({ default: mod.OnboardingWizard })),
  { ssr: false }
);
const RsvpOverlay = dynamic(
  () => import('./RsvpOverlay').then((mod) => ({ default: mod.RsvpOverlay })),
  { ssr: false }
);

const subscribeNoop = () => () => {};
function readOnboardingPending(): boolean {
  try {
    return !localStorage.getItem(STORAGE_KEYS.ONBOARDING_COMPLETED);
  } catch {
    return false;
  }
}

export function EventApp({ initialConference, initialEvents, initialConferenceTabs, archiveNotice }: { initialConference?: string; initialEvents?: ETHDenverEvent[]; initialConferenceTabs?: TabConfig[]; archiveNotice?: ArchiveNotice }) {
  const { config } = useAdminConfig();
  const { tabs: conferenceTabs } = useConferenceTabs(initialConferenceTabs);
  const {
    filters,
    setFilter,
    setConference,
    setDateTimeRange,
    toggleVibe,
    toggleFriend,
    toggleBool,
    setTimeMode,
    toggleTagMatchAll,
    clearFilters,
    activeFilterCount,
    toggleOrg,
  } = useFilters(initialConference, conferenceTabs);
  const { events, loading, error, loadAll: loadAllEvents, reload: reloadEvents, failedConference, retryConference } = useEvents(initialEvents, filters.conference);

  // Re-apply conference date range once dynamic tabs load
  // (fixes dates for conferences not in FALLBACK_TABS, e.g. Toronto Tech Week)
  useEffect(() => {
    if (initialConference && conferenceTabs.some(t => t.name === initialConference)) {
      setConference(initialConference);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conferenceTabs]);

  const {
    viewMode,
    setViewMode,
    applyUrlView,
    viewExplicit,
    contentScrolled,
    setContentScrolled,
    listMainRef,
    handleListScroll,
  } = useViewMode();

  const {
    itinerary,
    toggle: toggleItinerary,
    ready: itineraryReady,
  } = useItinerary();

  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const { pois, addPOI, removePOI, updatePOI, ownerNames } = usePOIs();

  const { friends, removeFriend, refreshFriends } = useFriends();
  const { friendItineraries, checkInCounts, checkInUsersByEvent, friendLocations, friendCheckIns, friendCheckInsFetchedAt } = useFriendsDependentData(friends);
  const { reactionsByEvent, toggleReaction } = useEventReactions();
  const commentCounts = useEventCommentCounts();

  const {
    showAuthForStar,
    handleItineraryToggle,
    handleToggleReaction,
    dismissAuth,
  } = useAuthGatedActions({
    itinerary,
    toggleItinerary,
    itineraryReady,
    toggleReaction,
    setFilter,
    itineraryOnly: filters.itineraryOnly,
  });

  const {
    availableConferences,
    availableTypes,
    availableVibes,
    conferenceEventCount,
    friendsForFilter,
    selectedFriendEventIds,
    friendsCountByEvent,
    friendsByEvent,
    checkedInFriendsByEvent,
  } = useConferenceData({
    events,
    filters,
    itinerary,
    friends,
    friendItineraries,
    checkInUsersByEvent,
    setFilter,
  });

  const { orgMapping } = useOrgs(filters.conference);

  const orgNames = useMemo(() => orgMapping.orgs.map(o => o.name), [orgMapping]);

  const orgEventCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const org of orgMapping.orgs) m.set(org.name, org.eventIds.length);
    return m;
  }, [orgMapping]);

  const friendEventCount = friendsCountByEvent.size;

  const orgEventCount = useMemo(() => {
    const ids = new Set<string>();
    for (const org of orgMapping.orgs) {
      for (const id of org.eventIds) ids.add(id);
    }
    return ids.size;
  }, [orgMapping]);

  const orgEventIds = useMemo(() => {
    if (filters.selectedOrgs.length === 0) return undefined;
    const ids = new Set<string>();
    for (const org of orgMapping.orgs) {
      if (filters.selectedOrgs.includes(org.name)) {
        for (const id of org.eventIds) ids.add(id);
      }
    }
    return ids;
  }, [orgMapping, filters.selectedOrgs]);

  const eventIdToOrgs = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const [eventId, orgNamesList] of Object.entries(orgMapping.eventOrgs)) {
      map.set(eventId, orgNamesList);
    }
    return map;
  }, [orgMapping]);

  const nowModeFilterOptions = useMemo(() => ({
    orgEventIds,
    eventIdToOrgs,
  }), [orgEventIds, eventIdToOrgs]);

  const { filteredEvents } = useNowMode({
    events,
    filters,
    itinerary,
    selectedFriendEventIds,
    filterOptions: nowModeFilterOptions,
  });

  const featuredEvents = useMemo(
    () => filters.itineraryOnly ? [] : extractFeaturedEvents(filteredEvents),
    [filteredEvents, filters.itineraryOnly],
  );

  // Events filtered by everything EXCEPT vibes — used to compute tag counts
  const baseFilteredEvents = useMemo(
    () => applyFilters(events, filters, itinerary, filters.timeMode !== 'off' ? getConferenceNow(filters.conference).getTime() : undefined, selectedFriendEventIds, { skipVibes: true, orgEventIds, eventIdToOrgs }),
    [events, filters, itinerary, selectedFriendEventIds, orgEventIds, eventIdToOrgs]
  );

  const tagCounts = useMemo(
    () => computeTagCounts(baseFilteredEvents),
    [baseFilteredEvents]
  );

  // Check-in hook + proximity watcher
  const { user: authUser } = useAuth();
  const {
    checkInToEvent,
    checkInToNearbyEvents,
    loading: checkInLoading,
    result: checkInResult,
  } = useEventCheckIn();

  const { getRsvpStatus, openRsvp, confirmRsvp, closeRsvp, activeRsvp } = useRsvp();
  const { profile } = useProfile();

  const liveEventIds = useMemo(() => {
    const now = getConferenceNow(filters.conference);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const map = new Map<string, 'green' | 'yellow' | 'red'>();
    for (const e of events) {
      if (passesNowFilter(e, now)) {
        const endMin = parseTimeToMinutes(e.endTime);
        let urgency: 'green' | 'yellow' | 'red' = 'green';
        if (endMin !== null) {
          const startMin = parseTimeToMinutes(e.startTime);
          let remaining: number;
          if (startMin !== null && endMin < startMin) {
            remaining = (endMin + 24 * 60) - nowMinutes;
          } else {
            remaining = endMin - nowMinutes;
          }
          if (remaining <= 30) urgency = 'red';
          else if (remaining <= 60) urgency = 'yellow';
        }
        map.set(e.id, urgency);
      }
    }
    return map;
  }, [events, filters.conference]);

  const liveItineraryCount = useMemo(() => {
    let count = 0;
    for (const id of itinerary) {
      if (liveEventIds.has(id)) count++;
    }
    return count;
  }, [itinerary, liveEventIds]);

  const [hasNearbyLiveEvents, setHasNearbyLiveEvents] = useState(false);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);

  // Proximity watcher: detect when user is within 150m of a live RSVP'd event
  const liveItineraryEvents = useMemo(
    () => events.filter((e) => itinerary.has(e.id) && liveEventIds.has(e.id) && e.lat && e.lng),
    [events, itinerary, liveEventIds]
  );
  const liveItineraryEventsRef = useRef<typeof events>([]);
  useEffect(() => {
    liveItineraryEventsRef.current = liveItineraryEvents;
  }, [liveItineraryEvents]);

  // Opt-in (profile settings): live GPS sharing + auto check-in on dwell
  useLocationSharing(!!profile?.share_live_location);
  const autoCheckIn = useAutoCheckIn({ enabled: !!profile?.auto_check_in, liveItineraryEvents });
  const handleAutoCheckInPosition = autoCheckIn.handlePosition;

  // Friends checked in at events are pinned at the venue, in place of raw GPS
  const venuePins = useMemo(() => {
    if (friendCheckIns.length === 0) return [];
    return deriveVenuePins(
      friendCheckIns,
      new Map(events.map((e) => [e.id, e])),
      new Map(friends.map((f) => [f.user_id, f])),
      { nowMs: friendCheckInsFetchedAt, isLive: (id) => liveEventIds.has(id) }
    );
  }, [friendCheckIns, friendCheckInsFetchedAt, events, friends, liveEventIds]);
  const gpsFriendLocations = useMemo(
    () => excludeFriendsAtVenues(friendLocations, venuePins),
    [friendLocations, venuePins]
  );

  useEffect(() => {
    if (liveItineraryCount <= 0 || !authUser) {
      setHasNearbyLiveEvents(false);
      return;
    }

    if (!navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude: uLat, longitude: uLng } = pos.coords;
        setUserLocation({ lat: uLat, lng: uLng });
        handleAutoCheckInPosition(pos);
        const nearby = liveItineraryEventsRef.current.some(
          (e) => distanceMeters(uLat, uLng, e.lat!, e.lng!) <= 150
        );
        setHasNearbyLiveEvents(nearby);
      },
      () => setHasNearbyLiveEvents(false),
      { maximumAge: 30000, enableHighAccuracy: false }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [liveItineraryCount, authUser, handleAutoCheckInPosition]);

  const handleBulkCheckIn = useCallback(() => {
    checkInToNearbyEvents(events, itinerary, filters.conference);
  }, [checkInToNearbyEvents, events, itinerary, filters.conference]);

  const handleItineraryFilterToggle = useCallback(() => {
    if (!authUser) {
      trackAuthPrompt('itinerary_button');
      setShowSignIn(true);
      return;
    }
    toggleBool('itineraryOnly');
  }, [authUser, toggleBool]);

  // Theme: read from admin config per-conference and apply
  // (not persisted: the user's own pick and the OS colour scheme decide when there is none)
  const { setConfigTheme } = useTheme();
  useEffect(() => {
    const configTheme = config && filters.conference
      ? ((config as Record<string, unknown>)[`theme:${filters.conference}`] as string | undefined)
      : undefined;
    const validIds = THEME_OPTIONS.map(t => t.id) as string[];
    setConfigTheme(configTheme && validIds.includes(configTheme) ? (configTheme as ThemeId) : null);
  }, [config, filters.conference, setConfigTheme]);

  // Filters in the URL (?start&end&time&tags&q&view): read once on load, then
  // mirrored back with replaceState (no history entries). Invalid params are
  // dropped by parseFilterParams.
  const urlParamsRef = useRef<UrlFilterState | null>(null);
  const urlApplyRunsRef = useRef(0);
  const [urlHydrated, setUrlHydrated] = useState(false);

  useEffect(() => {
    const run = urlApplyRunsRef.current++;
    if (run === 0) urlParamsRef.current = parseFilterParams(window.location.search);
    const p = urlParamsRef.current;
    if (p) {
      if (p.start && p.end) setDateTimeRange(p.start, p.end);
      // The effect above re-applies the conference's default dates when the
      // full tab list arrives (run 1); only the dates need re-asserting then.
      if (run === 0) {
        if (p.timeMode) setFilter('timeMode', p.timeMode);
        // Unknown tags are pruned by the effect that reconciles vibes with availableTypes/Vibes.
        if (p.tags) setFilter('vibes', p.tags);
        if (p.query) setFilter('searchQuery', p.query);
        if (p.view) applyUrlView(p.view);
      } else {
        // setDateTimeRange resets the time mode, so re-apply it after the dates.
        if (p.start && p.end && p.timeMode) setFilter('timeMode', p.timeMode);
        urlParamsRef.current = null;
      }
    }
    setUrlHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conferenceTabs]);

  const defaultRange = useMemo(
    () => getDateTimeRangeForConference(filters.conference, conferenceTabs),
    // Computed once per conference so "now" drifting doesn't rewrite the URL.
    [filters.conference, conferenceTabs]
  );

  // Sync URL with selected conference + filters. Debounced so typing in the
  // search box doesn't trip Safari's replaceState rate limit.
  useEffect(() => {
    if (!urlHydrated) return;
    const tab = getTabConfig(filters.conference, conferenceTabs);
    if (!tab?.slug) return;
    setConferenceProperty(tab.slug);
    const timer = setTimeout(() => {
      // Never write default-derived dates: compare to a fresh default too, so
      // "Clear filters" (which resets to the current "now") drops the params.
      const fresh = getDateTimeRangeForConference(filters.conference, conferenceTabs);
      const isFresh = filters.startDateTime === fresh.startDateTime && filters.endDateTime === fresh.endDateTime;
      const search = buildFilterSearch(window.location.search, {
        filters,
        defaultRange: isFresh ? fresh : defaultRange,
        view: viewExplicit ? viewMode : null,
      });
      const next = `/${tab.slug}${search}`;
      if (window.location.pathname + window.location.search !== next) {
        try {
          // Keep the #fragment (Supabase auth tokens / X linking use it).
          window.history.replaceState(null, '', next + window.location.hash);
        } catch {
          // Rate-limited or blocked (Safari SecurityError); the URL is best-effort.
        }
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [filters, defaultRange, viewMode, viewExplicit, urlHydrated, conferenceTabs]);

  const timeZoneLabel = useMemo(
    () => conferenceTimeZoneLabel(getTabConfig(filters.conference, conferenceTabs)),
    [filters.conference, conferenceTabs]
  );

  // Per-item A/B variant resolution
  const visitorId = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return getVisitorId();
  }, []);

  const resolvedSponsors = useMemo(
    () => resolveItemVariants(config?.sponsors || [], visitorId),
    [config?.sponsors, visitorId]
  );
  const resolvedNativeAds = useMemo(
    () => resolveItemVariants(config?.native_ads || [], visitorId),
    [config?.native_ads, visitorId]
  );

  // A/B Testing: find running tests by placement
  const abTests = useMemo(() => {
    const tests = (config as Record<string, unknown>)?.ab_tests as ABTest[] | undefined;
    return tests || [];
  }, [config]);

  const adFrequencyTest = useMemo(
    () => abTests.find(t => t.placement === 'ad-frequency' && t.status === 'running' && (!t.conference || t.conference === filters.conference)),
    [abTests, filters.conference]
  );

  const sponsorCopyTest = useMemo(
    () => abTests.find(t => t.placement === 'sponsor-copy' && t.status === 'running' && (!t.conference || t.conference === filters.conference)),
    [abTests, filters.conference]
  );

  const nativeAdContentTest = useMemo(
    () => abTests.find(t => t.placement === 'native-ad-content' && t.status === 'running' && (!t.conference || t.conference === filters.conference)),
    [abTests, filters.conference]
  );

  const {
    config: adFreqConfig,
    trackClick: trackAdFreqClick,
    isActive: adFreqActive,
  } = useABTest({ test: adFrequencyTest });

  const {
    trackClick: trackSponsorClick,
    isActive: sponsorTestActive,
  } = useABTest({ test: sponsorCopyTest });

  const {
    trackClick: trackNativeAdClick,
    isActive: nativeAdTestActive,
  } = useABTest({ test: nativeAdContentTest });

  // Derive ad frequency from A/B test config, default 8
  const adFrequency = adFreqActive && typeof adFreqConfig.frequency === 'number'
    ? adFreqConfig.frequency
    : 8;


  // Ad impression/click tracking for A/B tests
  const handleAdImpression = useCallback(() => {
    // Impressions are tracked via the useABTest hook automatically
  }, []);

  const handleAdClick = useCallback((_adId: string) => {
    if (adFreqActive) trackAdFreqClick({ ad_id: _adId });
    if (nativeAdTestActive) trackNativeAdClick({ ad_id: _adId });
  }, [adFreqActive, trackAdFreqClick, nativeAdTestActive, trackNativeAdClick]);

  const handleTickerSponsorClick = useCallback((url: string) => {
    if (sponsorTestActive) trackSponsorClick({ url });
  }, [sponsorTestActive, trackSponsorClick]);

  // Friends panel
  const [showFriends, setShowFriends] = useState(false);
  const [showSubmitEvent, setShowSubmitEvent] = useState(false);
  const [showSignIn, setShowSignIn] = useState(false);

  // Friend code (?fc=) URL handler
  const { toast: friendCodeToast } = useFriendCode({
    openAuth: () => setShowSignIn(true),
    refreshFriends,
  });

  const handleRsvp = useCallback((eventId: string, lumaUrl: string, eventName: string) => {
    if (!authUser) {
      trackAuthPrompt('rsvp');
      setShowSignIn(true);
      return;
    }
    trackRsvpOpen(eventId, eventName);
    openRsvp(eventId, lumaUrl, eventName);
  }, [authUser, openRsvp]);

  const handleRsvpConfirm = useCallback(() => {
    if (activeRsvp) {
      trackRsvpConfirm(activeRsvp.eventId, activeRsvp.eventName);
    }
    confirmRsvp();
  }, [activeRsvp, confirmRsvp]);

  // Stable callback refs for child prop stability
  const handleOpenFriends = useCallback(() => setShowFriends(true), []);
  const handleOpenSubmitEvent = useCallback(() => setShowSubmitEvent(true), []);
  const handleOpenSignIn = useCallback(() => setShowSignIn(true), []);
  const handleSearchChange = useCallback((q: string) => setFilter('searchQuery', q), [setFilter]);
  const handleCloseAuth = useCallback(() => { dismissAuth(); setShowSignIn(false); }, [dismissAuth]);
  const handleCloseSubmitEvent = useCallback(() => setShowSubmitEvent(false), []);
  const handleCloseFriends = useCallback(() => setShowFriends(false), []);

  // Lazy-loaded modals mount on first open, then stay mounted
  const submitEventMounted = useHasOpened(showSubmitEvent);
  const friendsMounted = useHasOpened(showFriends);
  const handleOnboardingAuth = useCallback(() => { setOnboardingOverride(false); setShowSignIn(true); }, []);

  const activeFilterSummary = useMemo(
    () => describeActiveFilters(filters, getDateTimeRangeForConference(filters.conference, conferenceTabs)),
    [filters, conferenceTabs]
  );

  // Memoized derived value
  const filteredItineraryCount = useMemo(
    () => filteredEvents.filter(e => itinerary.has(e.id)).length,
    [filteredEvents, itinerary]
  );

  // First-time users see a small dismissible banner instead of an auto-opened wizard.
  // Decided during the commit that hydrates the page (useSyncExternalStore re-renders
  // synchronously before paint), so there is no flash of the banner for returning users.
  const onboardingPending = useSyncExternalStore(
    subscribeNoop,
    readOnboardingPending,
    () => false,
  );
  const [onboardingOverride, setOnboardingOverride] = useState<boolean | null>(null);
  // The wizard only opens on request (banner click or the header "?"), never on its own.
  const showOnboarding = onboardingOverride ?? false;
  const showOnboardingBanner = onboardingPending && onboardingOverride === null;
  const setShowOnboarding = setOnboardingOverride;
  const onboardingMounted = useHasOpened(showOnboarding);
  const handleOpenIntro = useCallback(() => setOnboardingOverride(true), []);
  // The conference/interest steps need every conference's events; the welcome step doesn't.
  const handleOnboardingNeedsData = loadAllEvents;

  const handleOnboardingComplete = useCallback(
    (config: { conference: string; selectedTags: string[] }) => {
      localStorage.setItem(STORAGE_KEYS.ONBOARDING_COMPLETED, '1');
      setShowOnboarding(false);
      if (config.conference) {
        setConference(config.conference);
      }
      for (const tag of config.selectedTags) {
        toggleVibe(tag);
      }
    },
    [setConference, toggleVibe, setShowOnboarding]
  );

  const handleOnboardingDismiss = useCallback(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ONBOARDING_COMPLETED, '1');
    } catch {
      // storage unavailable (private mode / blocked) — still close
    }
    setShowOnboarding(false);
  }, [setShowOnboarding]);

  const conferenceEventCounts = useMemo(
    () => events.reduce<Record<string, number>>((acc, e) => {
      if (e.conference) {
        acc[e.conference] = (acc[e.conference] || 0) + 1;
      }
      return acc;
    }, {}),
    [events]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--theme-bg-primary)]">
        <Header
          events={events}
          itinerary={itinerary}
          onOpenFriends={handleOpenFriends}
          refreshFriends={refreshFriends}
        />
        <Loading />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[var(--theme-bg-primary)]">
        <Header
          events={events}
          itinerary={itinerary}
          onOpenFriends={handleOpenFriends}
          refreshFriends={refreshFriends}
        />
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3 px-4">
          <div role="alert" className="flex flex-col items-center">
            <EmptyState
              icon={WifiOff}
              title="We couldn't load events"
              description="Check your connection and try again. Your filters are saved."
            >
              <Button type="button" onClick={() => { reloadEvents(); }} className="mt-4">
                Try again
              </Button>
            </EmptyState>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ActiveFiltersContext.Provider value={activeFilterSummary}>
    <div className="h-dvh flex flex-col bg-[var(--theme-bg-primary)] overflow-hidden">
      <Header
        onOpenIntro={handleOpenIntro}
        events={events}
        itinerary={itinerary}
        onOpenFriends={handleOpenFriends}
        onSubmitEvent={handleOpenSubmitEvent}
        refreshFriends={refreshFriends}
        activeConference={filters.conference}
        hasNearbyLiveEvents={hasNearbyLiveEvents}
        onBulkCheckIn={handleBulkCheckIn}
        checkInLoading={checkInLoading}
      />

      {/* Folds away with the filter bar while scrolling (phones; always shown on lg) */}
      <div className={`shrink-0 transition-all duration-200 ${
        (viewMode === 'table' || viewMode === 'list' || viewMode === 'gallery') && contentScrolled && !filtersExpanded
          ? 'lg:overflow-visible lg:max-h-none overflow-hidden max-h-0'
          : ''
      }`}>
        <SponsorsTicker
          sponsors={resolvedSponsors}
          conference={filters.conference}
          onSponsorClick={handleTickerSponsorClick}
        />
      </div>

      {/* Filter bar -- collapses on scroll down in table/list views */}
      <div className={
        viewMode === 'table' || viewMode === 'list' || viewMode === 'gallery'
          ? `shrink-0 transition-all duration-200 ${contentScrolled && !filtersExpanded ? 'lg:overflow-visible lg:max-h-none overflow-hidden max-h-0' : ''}`
          : 'shrink-0'
      }>
        <FilterBar
          filters={filters}
          onSetConference={setConference}
          onSetDateTimeRange={setDateTimeRange}
          onToggleVibe={toggleVibe}
          onSetTimeMode={setTimeMode}
          onToggleTagMatchAll={toggleTagMatchAll}
          onClearFilters={clearFilters}
          activeFilterCount={activeFilterCount}
          availableConferences={availableConferences}
          availableTypes={availableTypes}
          availableVibes={availableVibes}
          tagCounts={tagCounts}
          friendsForFilter={friendsForFilter}
          selectedFriends={filters.selectedFriends}
          onToggleFriend={toggleFriend}
          searchQuery={filters.searchQuery}
          onSearchChange={handleSearchChange}
          onSubmitEvent={handleOpenSubmitEvent}
          onSignIn={handleOpenSignIn}
          orgNames={orgNames}
          orgEventCounts={orgEventCounts}
          selectedOrgs={filters.selectedOrgs}
          onToggleOrg={toggleOrg}
          conferenceTabs={conferenceTabs}
          itineraryCount={filteredItineraryCount}
          onItineraryToggle={handleItineraryFilterToggle}
          isItineraryActive={filters.itineraryOnly}
          onExpandedChange={setFiltersExpanded}
          friendEventCount={friendEventCount}
          orgEventCount={orgEventCount}
          resultCount={filteredEvents.length}
        />
        <ViewToolbar viewMode={viewMode} onViewChange={setViewMode} eventCount={filteredEvents.length} timeZoneLabel={timeZoneLabel} />
        {failedConference && failedConference === filters.conference && (
          <div role="alert" className="flex items-center justify-between gap-3 px-3 sm:px-4 py-2 text-sm bg-[var(--theme-bg-secondary)] border-b border-[var(--theme-border-secondary)] text-[var(--theme-text-secondary)]">
            <span>We couldn&apos;t load events for {failedConference}. Check your connection.</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => { retryConference(failedConference); }}>
              Try again
            </Button>
          </div>
        )}
      </div>

      {archiveNotice && filters.conference === archiveNotice.name && <ArchiveBanner notice={archiveNotice} />}

      {showOnboardingBanner && (
        <OnboardingBanner onOpen={handleOpenIntro} onDismiss={handleOnboardingDismiss} />
      )}

      {/* Main content area */}
      {viewMode === 'map' ? (
        <main key="map" className="flex-1 min-h-0">
          <MapViewWrapper
            events={filteredEvents}
            itinerary={itinerary}
            onItineraryToggle={handleItineraryToggle}
            isItineraryView={filters.itineraryOnly}
            friendsCountByEvent={friendsCountByEvent}
            friendsByEvent={friendsByEvent}
            checkedInFriendsByEvent={checkedInFriendsByEvent}
            checkInCounts={checkInCounts}
            reactionsByEvent={reactionsByEvent}
            onToggleReaction={handleToggleReaction}
            commentCounts={commentCounts}
            friendLocations={gpsFriendLocations}
            venuePins={venuePins}
            conference={filters.conference}
            pois={pois}
            onAddPOI={addPOI}
            onRemovePOI={removePOI}
            onUpdatePOI={updatePOI}
            ownerNames={ownerNames}
            onSignIn={handleOpenSignIn}
            conferenceTabs={conferenceTabs}
            onCheckIn={checkInToEvent}
            checkInLoading={checkInLoading}
            liveEventIds={liveEventIds}
            getRsvpStatus={getRsvpStatus}
            onRsvp={handleRsvp}
            filtersOpen={filtersExpanded}
          />
        </main>
      ) : viewMode === 'table' ? (
        <main key="table" className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden bg-[var(--theme-bg-list)]">
          <TableView
            events={filteredEvents}
            totalCount={conferenceEventCount}
            itinerary={itinerary}
            onItineraryToggle={handleItineraryToggle}
            onScrolledChange={setContentScrolled}
            friendsCountByEvent={friendsCountByEvent}
            friendsByEvent={friendsByEvent}
            checkedInFriendsByEvent={checkedInFriendsByEvent}
            checkInCounts={checkInCounts}
            reactionsByEvent={reactionsByEvent}
            onToggleReaction={handleToggleReaction}
            commentCounts={commentCounts}
            conference={filters.conference}
            featuredEvents={featuredEvents}
            isSignedIn={!!authUser}
            onSignIn={handleOpenSignIn}
            liveEventIds={liveEventIds}
            userLocation={userLocation}
            getRsvpStatus={getRsvpStatus}
            onRsvp={handleRsvp}
            onClearFilters={clearFilters}
          />
        </main>
      ) : viewMode === 'gallery' ? (
        <main key="gallery" ref={listMainRef} onScroll={handleListScroll} className="flex-1 min-h-0 overflow-y-auto bg-[var(--theme-bg-list)] pb-[var(--safe-area-bottom)]">
          <GalleryView
            events={filteredEvents}
            totalCount={conferenceEventCount}
            itinerary={itinerary}
            onItineraryToggle={handleItineraryToggle}
            friendsCountByEvent={friendsCountByEvent}
            friendsByEvent={friendsByEvent}
            checkedInFriendsByEvent={checkedInFriendsByEvent}
            checkInCounts={checkInCounts}
            reactionsByEvent={reactionsByEvent}
            onToggleReaction={handleToggleReaction}
            commentCounts={commentCounts}
            scrollContainerRef={listMainRef}
            conference={filters.conference}
            liveEventIds={liveEventIds}
            onClearFilters={clearFilters}
          />
        </main>
      ) : (
        <main key="list" ref={listMainRef} onScroll={handleListScroll} className="flex-1 min-h-0 overflow-y-auto bg-[var(--theme-bg-list)] [overflow-anchor:none] pb-[var(--safe-area-bottom)]">
          <ListView
            events={filteredEvents}
            totalCount={conferenceEventCount}
            itinerary={itinerary}
            onItineraryToggle={handleItineraryToggle}
            friendsCountByEvent={friendsCountByEvent}
            friendsByEvent={friendsByEvent}
            checkedInFriendsByEvent={checkedInFriendsByEvent}
            checkInCounts={checkInCounts}
            reactionsByEvent={reactionsByEvent}
            onToggleReaction={handleToggleReaction}
            commentCounts={commentCounts}
            nativeAds={resolvedNativeAds}
            scrollContainerRef={listMainRef}
            adFrequency={adFrequency}
            onAdImpression={handleAdImpression}
            onAdClick={handleAdClick}
            conference={filters.conference}
            featuredEvents={featuredEvents}
            onCheckIn={checkInToEvent}
            checkInLoading={checkInLoading}
            liveEventIds={liveEventIds}
            userLocation={userLocation}
            getRsvpStatus={getRsvpStatus}
            onRsvp={handleRsvp}
            onClearFilters={clearFilters}
          />
        </main>
      )}

      {hasNearbyLiveEvents && (
        <CheckInFAB
          liveItineraryCount={liveItineraryCount}
          onCheckIn={handleBulkCheckIn}
          loading={checkInLoading}
          result={checkInResult}
        />
      )}

      <AuthModal isOpen={showAuthForStar || showSignIn} onClose={handleCloseAuth} />
      {submitEventMounted && (
        <SubmitEventModal isOpen={showSubmitEvent} onClose={handleCloseSubmitEvent} upsellCopy={config?.upsell_copy} initialConference={filters.conference} conferenceTabs={conferenceTabs} />
      )}
      {friendsMounted && (
        <FriendsPanel
          isOpen={showFriends}
          onClose={handleCloseFriends}
          friends={friends}
          onRemoveFriend={removeFriend}
        />
      )}
      {onboardingMounted && (
        <OnboardingWizard
          isOpen={showOnboarding}
          onComplete={handleOnboardingComplete}
          onDismiss={handleOnboardingDismiss}
          availableConferences={availableConferences}
          conferenceEventCounts={conferenceEventCounts}
          events={events}
          onOpenAuth={handleOnboardingAuth}
          onNeedData={handleOnboardingNeedsData}
          conferenceTabs={conferenceTabs}
        />
      )}
      {activeRsvp && (
        <RsvpOverlay
          eventName={activeRsvp.eventName}
          lumaUrl={activeRsvp.lumaUrl}
          userName={profile?.rsvp_name ?? profile?.display_name}
          userEmail={profile?.email}
          userXHandle={profile?.x_handle}
          userTelegram={profile?.telegram_handle}
          userCompany={profile?.company}
          userLinkedin={profile?.linkedin_url}
          userJobTitle={profile?.job_title}
          onConfirm={handleRsvpConfirm}
          onClose={closeRsvp}
        />
      )}
      {autoCheckIn.toast && (
        <AutoCheckInToast
          eventName={autoCheckIn.toast.eventName}
          onUndo={autoCheckIn.undo}
          onDismiss={autoCheckIn.dismiss}
        />
      )}
      {friendCodeToast && (
        <div className={`fixed bottom-[calc(1.5rem+var(--safe-area-bottom))] left-1/2 -translate-x-1/2 z-[var(--z-toast)] px-4 py-3 rounded-lg shadow-lg text-sm font-medium transition-opacity duration-300 ${
          friendCodeToast.type === 'success'
            ? 'bg-success text-success-on'
            : 'bg-danger text-danger-on'
        }`}>
          {friendCodeToast.message}
        </div>
      )}
    </div>
    </ActiveFiltersContext.Provider>
  );
}
