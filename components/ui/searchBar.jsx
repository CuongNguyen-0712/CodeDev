'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import debounce from 'lodash/debounce';

import { normalizeSearch, SEARCH_MAX_LENGTH } from '@/lib/listFilters';

import { Badge } from '@/components/shadcn/badge';
import { Button } from '@/components/shadcn/button';
import { InputGroupButton } from '@/components/shadcn/input-group';
import SearchInput from '@/components/ui/searchInput';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/shadcn/popover';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/shadcn/sheet';
import { Separator } from '@/components/shadcn/separator';
import { Spinner } from '@/components/shadcn/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/shadcn/toggle-group';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

import { LuSlidersHorizontal, LuX } from 'react-icons/lu';

// `t`: the shell.search translator; fields it has no label for fall back to the capitalised name.
const labelFor = (t, name) => (t.has(`fields.${name}`) ? t(`fields.${name}`) : (name ? name.charAt(0).toUpperCase() + name.slice(1) : ''));

const toArray = (raw) => (Array.isArray(raw)
    ? raw
    : raw !== undefined && raw !== null && raw !== ''
        ? [raw]
        : []);

const countValues = (filter) => Object.values(filter || {}).reduce((acc, val) => {
    if (Array.isArray(val)) return acc + val.length;
    if (val !== undefined && val !== null && val !== '') return acc + 1;
    return acc;
}, 0);

// Single-choice fields render as a segmented control with an "Any" option.
const isSegmentedField = (fieldName, itemsCount) => (
    fieldName === 'price' ||
    fieldName === 'rating' ||
    (itemsCount > 0 && itemsCount <= 6 && (fieldName === 'type' || fieldName === 'bedrooms' || fieldName === 'bathrooms'))
);

const selectedToggle = "data-[state=on]:border-primary/40 data-[state=on]:bg-primary-soft data-[state=on]:text-primary-soft-foreground";

function FilterFormBody({
    totalDraftFilters,
    handleResetDraftFilter,
    filterFields,
    draftFilter,
    setDraftValues,
    handleCancelFilter,
    handleApplyFilter,
    isMobile = false,
}) {
    const t = useTranslations('shell.search');
    const tc = useTranslations('common');
    return (
        // flex-1 + min-h-0: when the popover is capped to the viewport the field list scrolls and the footer stays whole.
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-3">
                <p className="flex items-center gap-2 text-sm font-semibold">
                    {t('filters')}
                    {totalDraftFilters > 0 && (
                        <span className="text-xs font-normal text-muted-foreground tabular">
                            {t('selected', { count: totalDraftFilters })}
                        </span>
                    )}
                </p>
                <Button variant="ghost" size="xs" onClick={handleResetDraftFilter} disabled={totalDraftFilters === 0}>
                    {t('clearAll')}
                </Button>
            </div>
            <Separator />

            <div className={cn("space-y-4 overflow-y-auto px-4 py-4 flex-1 min-h-0", isMobile ? "max-h-[55vh]" : "max-h-[min(60vh,26rem)]")}>
                {filterFields.map((field) => {
                    const items = Array.isArray(field.items) ? field.items : [];
                    const selected = toArray(draftFilter[field.name]).map(String);
                    const segmented = isSegmentedField(field.name, items.length);
                    const labelId = `filter-${field.name}-label`;

                    return (
                        <div key={field.name} className="space-y-2">
                            <p id={labelId} className="text-xs font-medium text-muted-foreground">
                                {labelFor(t, field.name)}
                            </p>
                            {segmented ? (
                                <ToggleGroup
                                    type="single"
                                    variant="outline"
                                    size="sm"
                                    spacing={1}
                                    aria-labelledby={labelId}
                                    value={selected[0] ?? 'any'}
                                    onValueChange={(v) => setDraftValues(field, v && v !== 'any' ? [v] : [])}
                                    className="w-full flex-wrap justify-start"
                                >
                                    <ToggleGroupItem value="any" className={selectedToggle}>{t('any')}</ToggleGroupItem>
                                    {items.map((item) => (
                                        <ToggleGroupItem key={String(item.value)} value={String(item.value)} className={selectedToggle}>
                                            {field.name === 'rating' ? t('stars', { value: item.value }) : item.name}
                                        </ToggleGroupItem>
                                    ))}
                                </ToggleGroup>
                            ) : (
                                <ToggleGroup
                                    type="multiple"
                                    variant="outline"
                                    size="sm"
                                    spacing={1}
                                    aria-labelledby={labelId}
                                    value={selected}
                                    onValueChange={(v) => setDraftValues(field, v)}
                                    className="w-full flex-wrap justify-start"
                                >
                                    {items.map((item) => (
                                        <ToggleGroupItem key={String(item.value)} value={String(item.value)} className={selectedToggle}>
                                            {item.name}
                                        </ToggleGroupItem>
                                    ))}
                                </ToggleGroup>
                            )}
                        </div>
                    );
                })}
            </div>

            <Separator />
            <div className={cn("bg-background shrink-0", isMobile ? "grid grid-cols-2 gap-2 p-3" : "flex justify-end gap-2 px-4 py-3")}>
                <Button variant={isMobile ? "outline" : "ghost"} size="sm" onClick={handleCancelFilter}>{tc('cancel')}</Button>
                <Button size="sm" onClick={handleApplyFilter}>{t('apply')}</Button>
            </div>
        </div>
    );
}

export default function SearchBar({
    data = [],
    filter: propFilter,
    search: propSearch,
    value: propValue,
    setSearch,
    setFilter,
    pending = false,
    defaultFilter = {},
    placeholderText,
    placeholder,
    isFilter = true,
    onSubmit,
    submit,
    className = '',
}) {
    const t = useTranslations('shell.search');
    const tc = useTranslations('common');
    const isMobile = useIsMobile();
    const filterFields = useMemo(() => (Array.isArray(data) ? data : []), [data]);

    const initialFilter = useMemo(() => {
        const base = {};
        for (const field of filterFields) {
            if (field?.name) {
                base[field.name] = toArray(defaultFilter?.[field.name]);
            }
        }
        return base;
    }, [filterFields, defaultFilter]);

    const effectiveExternalSearch = propSearch !== undefined ? propSearch : propValue;

    const [state, setState] = useState({
        showFilter: false,
        filter: propFilter !== undefined ? propFilter : initialFilter,
        search: effectiveExternalSearch !== undefined ? effectiveExternalSearch : '',
    });

    const [inputValue, setInputValue] = useState(
        effectiveExternalSearch !== undefined ? effectiveExternalSearch : ''
    );

    // Currently applied filter (source of truth for active results)
    const appliedFilter = useMemo(() => {
        return propFilter !== undefined ? propFilter : state.filter;
    }, [propFilter, state.filter]);

    // Draft filter: edited in the panel, applied on "Apply filters"
    const [draftFilter, setDraftFilter] = useState(appliedFilter);

    // Props and the applied filter are mirrored into local state during render when they change
    // (not in effects, which would render once more with stale values).
    const [synced, setSynced] = useState({ appliedFilter, propFilter, search: effectiveExternalSearch });
    if (synced.appliedFilter !== appliedFilter || synced.propFilter !== propFilter || synced.search !== effectiveExternalSearch) {
        setSynced({ appliedFilter, propFilter, search: effectiveExternalSearch });
        if (synced.appliedFilter !== appliedFilter) setDraftFilter(appliedFilter);
        if (synced.propFilter !== propFilter && propFilter !== undefined) {
            setState((prev) => ({ ...prev, filter: propFilter }));
        }
        // The parent may hand back a normalised term (trimmed, single spaces): only overwrite the
        // input when the meaning differs, so a trailing space being typed is not swallowed.
        if (synced.search !== effectiveExternalSearch && effectiveExternalSearch !== undefined
            && normalizeSearch(effectiveExternalSearch) !== normalizeSearch(inputValue)) {
            setInputValue(effectiveExternalSearch);
            setState((prev) => ({ ...prev, search: effectiveExternalSearch }));
        }
    }

    const handleDebounce = useMemo(
        () =>
            debounce((value) => {
                setState((prev) => ({ ...prev, search: value }));
                if (typeof setSearch === 'function') {
                    setSearch(value);
                }
            }, 350),
        [setSearch]
    );

    useEffect(() => () => handleDebounce.cancel(), [handleDebounce]);

    const handleChange = (e) => {
        const val = e.target.value;
        setInputValue(val);
        handleDebounce(val);
    };

    const handleClearSearch = () => {
        setInputValue('');
        handleDebounce.cancel();
        setState((prev) => ({ ...prev, search: '' }));
        if (typeof setSearch === 'function') {
            setSearch('');
        }
    };

    // Replace one field's values in the draft. Values come back from the
    // toggle group as strings, so map them to the original item values.
    const setDraftValues = useCallback((field, nextValues) => {
        const items = Array.isArray(field.items) ? field.items : [];
        const mapped = nextValues
            .map((v) => items.find((it) => String(it.value) === String(v))?.value ?? v);
        setDraftFilter((prev) => ({ ...prev, [field.name]: mapped }));
    }, []);

    const emptyFilter = useMemo(() => filterFields.reduce((acc, field) => {
        if (field?.name) acc[field.name] = [];
        return acc;
    }, {}), [filterFields]);

    const handleResetDraftFilter = () => setDraftFilter(emptyFilter);

    const handleApplyFilter = useCallback(() => {
        setState((prev) => ({ ...prev, showFilter: false, filter: draftFilter }));
        if (isFilter && typeof setFilter === 'function') {
            setFilter(draftFilter);
        }
    }, [draftFilter, isFilter, setFilter]);

    const handleCancelFilter = useCallback(() => {
        setDraftFilter(appliedFilter);
        setState((prev) => ({ ...prev, showFilter: false }));
    }, [appliedFilter]);

    const handleOpenChange = (open) => {
        if (open) {
            setDraftFilter(appliedFilter);
            setState((prev) => ({ ...prev, showFilter: true }));
        } else {
            handleCancelFilter();
        }
    };

    const handleRemoveAppliedFilter = useCallback((name, val) => {
        const nextFilter = {
            ...appliedFilter,
            [name]: toArray(appliedFilter[name]).filter((v) => String(v) !== String(val)),
        };
        setState((prev) => ({ ...prev, filter: nextFilter }));
        setDraftFilter(nextFilter);
        if (isFilter && typeof setFilter === 'function') {
            setFilter(nextFilter);
        }
    }, [appliedFilter, isFilter, setFilter]);

    const handleClearAllAppliedFilters = useCallback(() => {
        setState((prev) => ({ ...prev, filter: emptyFilter }));
        setDraftFilter(emptyFilter);
        if (isFilter && typeof setFilter === 'function') {
            setFilter(emptyFilter);
        }
    }, [emptyFilter, isFilter, setFilter]);

    const effectiveSubmit = onSubmit || submit;
    const handleSubmit = (e) => {
        e.preventDefault();
        handleDebounce.cancel();

        const filterToSubmit = state.showFilter ? draftFilter : appliedFilter;
        if (state.showFilter) {
            setState((prev) => ({ ...prev, showFilter: false, filter: draftFilter }));
        }

        if (effectiveSubmit) {
            effectiveSubmit(inputValue);
        } else {
            if (setSearch) setSearch(inputValue);
            if (isFilter && setFilter) setFilter(filterToSubmit);
        }
    };

    const totalAppliedFilters = useMemo(() => countValues(appliedFilter), [appliedFilter]);
    const totalDraftFilters = useMemo(() => countValues(draftFilter), [draftFilter]);

    const effectivePlaceholder = placeholder || placeholderText || tc('search');
    const hasFilters = isFilter && filterFields.length > 0;

    return (
        <div className={`flex w-full flex-col gap-2.5 ${className}`}>
            <form onSubmit={handleSubmit} role="search" className="w-full">
                <SearchInput
                    className="h-10 bg-background"
                    name="search"
                    label={effectivePlaceholder}
                    maxLength={SEARCH_MAX_LENGTH}
                    value={inputValue}
                    onChange={handleChange}
                    onClear={pending ? undefined : handleClearSearch}
                >
                        {pending && <Spinner className="text-muted-foreground" aria-label={t('loadingResults')} />}

                        {hasFilters && (
                            isMobile ? (
                                <Sheet open={state.showFilter} onOpenChange={handleOpenChange}>
                                    <SheetTrigger asChild>
                                        <InputGroupButton
                                            size="sm"
                                            variant="ghost"
                                            className="data-[state=open]:bg-accent"
                                            aria-label={totalAppliedFilters > 0 ? t('filtersApplied', { count: totalAppliedFilters }) : t('filters')}
                                        >
                                            <LuSlidersHorizontal />
                                            <span className="max-sm:sr-only">{t('filters')}</span>
                                            {totalAppliedFilters > 0 && (
                                                <Badge variant="primary" className="h-4 min-w-4 px-1 tabular">
                                                    {totalAppliedFilters}
                                                </Badge>
                                            )}
                                        </InputGroupButton>
                                    </SheetTrigger>
                                    <SheetContent
                                        side="bottom"
                                        showCloseButton={false}
                                        className="flex max-h-[85vh] flex-col gap-0 rounded-t-2xl border-t bg-background p-0"
                                    >
                                        <div className="mx-auto my-2.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" aria-hidden="true" />
                                        <SheetHeader className="sr-only">
                                            <SheetTitle>{t('filters')}</SheetTitle>
                                            <SheetDescription>{t('filterResults')}</SheetDescription>
                                        </SheetHeader>
                                        <FilterFormBody
                                            totalDraftFilters={totalDraftFilters}
                                            handleResetDraftFilter={handleResetDraftFilter}
                                            filterFields={filterFields}
                                            draftFilter={draftFilter}
                                            setDraftValues={setDraftValues}
                                            handleCancelFilter={handleCancelFilter}
                                            handleApplyFilter={handleApplyFilter}
                                            isMobile={true}
                                        />
                                    </SheetContent>
                                </Sheet>
                            ) : (
                                <Popover open={state.showFilter} onOpenChange={handleOpenChange}>
                                    <PopoverTrigger asChild>
                                        <InputGroupButton
                                            size="sm"
                                            variant="ghost"
                                            className="data-[state=open]:bg-accent"
                                            aria-label={totalAppliedFilters > 0 ? t('filtersApplied', { count: totalAppliedFilters }) : t('filters')}
                                        >
                                            <LuSlidersHorizontal />
                                            <span className="max-sm:sr-only">{t('filters')}</span>
                                            {totalAppliedFilters > 0 && (
                                                <Badge variant="primary" className="h-4 min-w-4 px-1 tabular">
                                                    {totalAppliedFilters}
                                                </Badge>
                                            )}
                                        </InputGroupButton>
                                    </PopoverTrigger>
                                    {/* The trigger sits inside the input, so the offset clears the input's bottom edge. */}
                                    <PopoverContent
                                        align="end"
                                        sideOffset={14}
                                        alignOffset={-8}
                                        // Top padding = the sticky page header's height (h-12), so it stops flush under it; it hides once its trigger scrolls away.
                                        collisionPadding={{ top: 48, right: 12, bottom: 12, left: 12 }}
                                        hideWhenDetached
                                        className="flex max-h-(--radix-popover-content-available-height) w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl p-0"
                                    >
                                        <FilterFormBody
                                            totalDraftFilters={totalDraftFilters}
                                            handleResetDraftFilter={handleResetDraftFilter}
                                            filterFields={filterFields}
                                            draftFilter={draftFilter}
                                            setDraftValues={setDraftValues}
                                            handleCancelFilter={handleCancelFilter}
                                            handleApplyFilter={handleApplyFilter}
                                            isMobile={false}
                                        />
                                    </PopoverContent>
                                </Popover>
                            )
                        )}
                </SearchInput>
            </form>

            {hasFilters && totalAppliedFilters > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" aria-label={t('activeFilters')}>
                    {filterFields.map((field) => {
                        const items = Array.isArray(field.items) ? field.items : [];
                        return toArray(appliedFilter[field.name]).map((val) => {
                            const label = items.find((it) => String(it.value) === String(val))?.name || val;
                            return (
                                <Button
                                    key={`${field.name}-${val}`}
                                    variant="outline"
                                    size="xs"
                                    onClick={() => handleRemoveAppliedFilter(field.name, val)}
                                    aria-label={t('removeFilter', { field: labelFor(t, field.name), value: label })}
                                    className="h-7 gap-1.5 font-normal"
                                >
                                    <span className="text-muted-foreground">{labelFor(t, field.name)}:</span>
                                    <span className="font-medium">{label}</span>
                                    <LuX className="text-muted-foreground" />
                                </Button>
                            );
                        });
                    })}
                    <Button variant="ghost" size="xs" className="h-7 text-muted-foreground" onClick={handleClearAllAppliedFilters}>
                        {t('resetFilters')}
                    </Button>
                </div>
            )}
        </div>
    );
}
