// src/ui/SearchBar.tsx
import { useState, useEffect, useRef } from 'preact/hooks';
import type { JSX } from 'preact';
import { Search, X, MapPin, Loader2 } from 'lucide-preact';
import { searchPlace, type GeocodingResult, MIN_QUERY_LENGTH } from '../data/geocoder';
import { t } from '../i18n/index';

export interface SearchBarProps {
  onSelectResult: (result: GeocodingResult) => void;
}

export function SearchBar({ onSelectResult }: SearchBarProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodingResult[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isSelectingRef = useRef(false);

  // Debounced search-as-you-type (400 ms) via Photon
  useEffect(() => {
    if (isSelectingRef.current) {
      isSelectingRef.current = false;
      return;
    }

    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      setResults([]);
      setIsOpen(false);
      setIsLoading(false);
      setActiveIndex(-1);
      return;
    }

    const timer = setTimeout(async () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsLoading(true);

      try {
        const res = await searchPlace(trimmed, {
          explicitEnter: false,
          signal: controller.signal,
        });

        if (!controller.signal.aborted) {
          setResults(res);
          setIsOpen(res.length > 0);
          setIsLoading(false);
          setActiveIndex(-1);
        }
      } catch {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, 400);

    return () => {
      clearTimeout(timer);
    };
  }, [query]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);

  const handleSelect = (result: GeocodingResult) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    isSelectingRef.current = true;
    setQuery(result.name);
    setIsOpen(false);
    setActiveIndex(-1);
    onSelectResult(result);
  };

  const handleClear = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setQuery('');
    setResults([]);
    setIsOpen(false);
    setActiveIndex(-1);
    setIsLoading(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = async (e: JSX.TargetedKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen && results.length > 0) {
        setIsOpen(true);
        setActiveIndex(0);
        return;
      }
      if (results.length > 0) {
        setActiveIndex((prev) => (prev < results.length - 1 ? prev + 1 : 0));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((prev) => (prev > 0 ? prev - 1 : results.length - 1));
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setActiveIndex(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const trimmed = query.trim();
      if (trimmed.length < MIN_QUERY_LENGTH) {
        return;
      }

      // If item is actively highlighted, select it immediately
      if (activeIndex >= 0 && results[activeIndex]) {
        const selected = results[activeIndex];
        if (selected) {
          handleSelect(selected);
          return;
        }
      }

      // If dropdown is already open and top result exists, select it
      if (isOpen && results.length > 0 && results[0]) {
        handleSelect(results[0]);
        return;
      }

      // Explicit Enter immediate search (Photon + Nominatim fallback)
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsLoading(true);

      try {
        const res = await searchPlace(trimmed, {
          explicitEnter: true,
          signal: controller.signal,
        });

        if (!controller.signal.aborted) {
          setResults(res);
          setIsLoading(false);
          setActiveIndex(-1);
          if (res.length > 0) {
            setIsOpen(true);
          } else {
            setIsOpen(false);
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }
  };

  return (
    <div class="search-bar-container" ref={containerRef}>
      <style>{`
        .search-bar-container {
          position: relative;
          width: 100%;
          max-width: 420px;
        }
        .search-input-wrapper {
          display: flex;
          align-items: center;
          position: relative;
          background: var(--bg-surface);
          border: 1px solid var(--border-subtle);
          border-radius: 6px;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        .search-input-wrapper:focus-within {
          border-color: var(--accent);
          box-shadow: 0 0 0 2px var(--accent-subtle);
        }
        .search-left-icon {
          position: absolute;
          left: 10px;
          color: var(--text-secondary);
          pointer-events: none;
          display: flex;
          align-items: center;
        }
        .search-input {
          width: 100%;
          padding: 8px 32px 8px 34px;
          font-size: 0.85rem;
          font-family: inherit;
          border: none;
          outline: none;
          background: transparent;
          color: var(--text-primary);
        }
        .search-input::placeholder {
          color: var(--text-muted);
        }
        .search-clear-btn {
          position: absolute;
          right: 8px;
          background: none;
          border: none;
          color: var(--text-secondary);
          cursor: pointer;
          display: flex;
          align-items: center;
          padding: 2px;
          border-radius: 4px;
        }
        .search-clear-btn:hover {
          color: var(--text-primary);
        }
        .search-results-dropdown {
          position: absolute;
          top: calc(100% + 4px);
          left: 0;
          right: 0;
          background: var(--bg-surface);
          border: 1px solid var(--border-subtle);
          border-radius: 6px;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
          max-height: 300px;
          overflow-y: auto;
          z-index: 1000;
          padding: 4px 0;
          list-style: none;
          margin: 0;
        }
        .search-result-item {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          padding: 8px 12px;
          cursor: pointer;
          transition: background 0.1s ease;
        }
        .search-result-item:hover,
        .search-result-item.active {
          background: var(--accent-subtle);
        }
        .search-result-pin {
          color: var(--accent);
          margin-top: 2px;
          flex-shrink: 0;
        }
        .search-result-text {
          flex: 1;
          min-width: 0;
        }
        .search-result-title {
          font-size: 0.85rem;
          font-weight: 500;
          color: var(--text-primary);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .search-result-subtitle {
          font-size: 0.75rem;
          color: var(--text-secondary);
          margin-top: 2px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .search-result-source {
          font-family: var(--font-mono);
          font-size: 0.65rem;
          color: var(--text-muted);
          padding-left: 6px;
          flex-shrink: 0;
        }
        @keyframes search-spinner {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .search-icon-loading {
          animation: search-spinner 1s linear infinite;
        }
      `}</style>

      <div class="search-input-wrapper">
        <span class="search-left-icon" aria-hidden="true">
          {isLoading ? (
            <Loader2 size={16} class="search-icon-loading" />
          ) : (
            <Search size={16} />
          )}
        </span>

        <input
          ref={inputRef}
          type="text"
          class="search-input"
          value={query}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchLabel')}
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-controls="search-results-list"
          aria-activedescendant={activeIndex >= 0 ? `search-result-${activeIndex}` : undefined}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
          onKeyDown={handleKeyDown}
        />

        {query.length > 0 && (
          <button
            type="button"
            class="search-clear-btn"
            aria-label={t('searchClear')}
            onClick={handleClear}
          >
            <X size={15} />
          </button>
        )}
      </div>

      {isOpen && results.length > 0 && (
        <ul
          id="search-results-list"
          class="search-results-dropdown"
          role="listbox"
          aria-label={t('searchSuggestions')}
        >
          {results.map((result, idx) => (
            <li
              key={result.id}
              id={`search-result-${idx}`}
              role="option"
              aria-selected={idx === activeIndex}
              class={`search-result-item ${idx === activeIndex ? 'active' : ''}`}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => handleSelect(result)}
            >
              <MapPin size={15} class="search-result-pin" aria-hidden="true" />
              <div class="search-result-text">
                <div class="search-result-title">{result.name}</div>
                {result.subtitle && (
                  <div class="search-result-subtitle">{result.subtitle}</div>
                )}
              </div>
              <span class="search-result-source">
                {result.source === 'photon-osm' ? 'Photon' : 'Nominatim'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
