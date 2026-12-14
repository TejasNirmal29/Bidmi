import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Flex, Typography, Grid, Card, Input, Tag } from "antd";
import { ArrowRightOutlined, BulbOutlined, CloseOutlined, QuestionCircleOutlined, SearchOutlined } from "@ant-design/icons";
import "./home-page-shell.css";

const { Text } = Typography;
const { useBreakpoint } = Grid;

const BRAND = "#701a40";

function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase();
}

function getSearchableItemText(item) {
  if (!item || typeof item !== "object") return "";
  const fields = [item.label, item.title, item.desc, item.key, item.path, item.keywords, item.aliases];
  const nested = [item.children, item.items, item.subItems, item.routes, item.pages]
    .flatMap((entries) => Array.isArray(entries) ? entries.map(getSearchableItemText) : []);
  return [...fields, ...nested].flat(Infinity).filter(Boolean).join(" ");
}

export function HomePageShell({ items, helpPath, onItemClick, children }) {
  const screens = useBreakpoint();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [activeResult, setActiveResult] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef(null);
  const inputRef = useRef(null);
  const resultRefs = useRef([]);

  const visibleHomeItems = useMemo(
    () => (items ?? []).filter((item) => item?.key !== "settings" && item?.key !== "company-profile" && item?.key !== "profile" && !String(item?.path ?? "").endsWith("/settings")),
    [items],
  );

  const filteredItems = useMemo(() => {
    const query = normalizeSearchText(search).trim();
    if (!query) return visibleHomeItems;
    const terms = query.split(/\s+/).filter(Boolean);
    const matches = (item) => {
      const text = normalizeSearchText(getSearchableItemText(item));
      const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      return terms.every((term) => text.includes(term) || words.some((word) => word.startsWith(term)));
    };

    return visibleHomeItems.flatMap((item) => {
      const matchingPages = (item.pages ?? []).filter(matches);
      if (matchingPages.length) {
        return matchingPages.map((page) => ({
          ...page,
          key: `page:${item.key}:${page.key}`,
          icon: item.icon,
          color: item.color,
          searchParent: item.label,
        }));
      }
      return matches(item) ? [item] : [];
    });
  }, [visibleHomeItems, search]);

  // Search across every role-filtered navigation destination, including tabs and
  // subpages that do not have their own dashboard tile (for example Settings tabs).
  const navigationResults = useMemo(() => {
    const query = normalizeSearchText(search).trim();
    if (!query) return [];
    const terms = query.split(/\s+/).filter(Boolean);
    const matches = (item) => {
      const text = normalizeSearchText(getSearchableItemText(item));
      const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      return terms.every((term) => text.includes(term) || words.some((word) => word.startsWith(term)));
    };
    const candidates = (items ?? []).flatMap((parent) => {
      const pages = (parent.pages ?? []).filter(matches);
      if (pages.length) return pages.map((page) => ({
        ...page,
        key: `search:${parent.key}:${page.key}`,
        icon: page.icon ?? parent.icon,
        color: page.color ?? parent.color,
        searchParent: parent.label,
        searchDescription: page.desc ?? page.description ?? parent.desc,
      }));
      return matches(parent) ? [{ ...parent, searchDescription: parent.desc }] : [];
    });
    const score = (item) => {
      const title = normalizeSearchText(item.label ?? item.title);
      const category = normalizeSearchText(item.searchParent ?? "");
      const description = normalizeSearchText(item.searchDescription ?? item.desc ?? "");
      const keywords = normalizeSearchText(item.keywords ?? item.aliases ?? "");
      return terms.reduce((total, term) => total +
        (title === query ? 100 : title.startsWith(query) ? 60 : title.includes(query) ? 40 : 0) +
        (category.includes(term) ? 15 : 0) +
        (title.includes(term) ? 20 : 0) +
        (keywords.includes(term) ? 15 : 0) +
        (description.includes(term) ? 5 : 0), 0);
    };
    return candidates.sort((a, b) => score(b) - score(a)).slice(0, 8);
  }, [items, search]);

  useEffect(() => {
    setActiveResult(0);
    setSearchOpen(Boolean(search.trim()));
  }, [search]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (searchRef.current && !searchRef.current.contains(event.target)) setSearchOpen(false);
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    resultRefs.current[activeResult]?.scrollIntoView?.({ block: "nearest" });
  }, [activeResult, searchOpen]);

  const openResult = (item) => {
    if (!item?.path) return;
    setSearchOpen(false);
    setSearch("");
    navigate(item.path);
  };

  const onSearchKeyDown = (event) => {
    if (event.key === "Escape") {
      setSearchOpen(false);
      return;
    }
    if (!searchOpen || !navigationResults.length) {
      if (event.key === "Enter" && filteredItems.length) {
        event.preventDefault();
        navigate(filteredItems[0].path);
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveResult((index) => (index + 1) % navigationResults.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveResult((index) => (index - 1 + navigationResults.length) % navigationResults.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      openResult(navigationResults[activeResult] ?? navigationResults[0]);
    }
  };

  const count = visibleHomeItems.length;

  // Logic for columns
  const cols = Math.max(
    1,
    screens.xl ? Math.min(count, 3) : screens.md ? Math.min(count, 2) : 1,
  );

  const footerInset = screens.md ? 24 : 16;
  const tileGridWidth = screens.md
    ? cols * 210 + Math.max(0, cols - 1) * 32
    : "100%";
  const searchWidth = screens.md ? tileGridWidth + 24 : "100%";

  return (
    <Flex
      vertical
      align="center"
      justify="flex-start"
      className="full-height home-page-shell"
      style={{
        paddingTop: screens.md ? 64 : 36,
        paddingRight: screens.md ? 24 : 16,
        paddingBottom: 72,
        paddingLeft: screens.md ? 24 : 16,
        position: "relative",
      }}
    >
      <div ref={searchRef} className="home-search-wrap" style={{ width: "100%", maxWidth: searchWidth }}>
        <Input
          ref={inputRef}
          className="home-module-search"
          role="combobox"
          aria-autocomplete="list"
          aria-label="Search dashboard screens and subcategories"
          aria-expanded={searchOpen && Boolean(search.trim())}
          aria-controls="home-navigation-results"
          aria-activedescendant={searchOpen && navigationResults.length ? `home-navigation-result-${activeResult}` : undefined}
          placeholder="Search screens, modules, or subcategories (e.g. billing, budgets, RFQs)..."
          prefix={<SearchOutlined style={{ color: "rgba(255,255,255,0.75)" }} />}
          suffix={search ? <Button type="text" size="small" aria-label="Clear search" icon={<CloseOutlined />} onClick={() => { setSearch(""); setSearchOpen(false); inputRef.current?.focus?.(); }} /> : null}
          value={search}
          onFocus={() => { if (search.trim()) setSearchOpen(true); }}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={onSearchKeyDown}
          style={{ width: "100%", marginBottom: 24 }}
        />
        {searchOpen && search.trim() && (
          <div className="home-search-results" id="home-navigation-results">
            {navigationResults.length ? <>
              <div className="home-search-results-header">
                <span><BulbOutlined style={{ color: "#f59e0b" }} /> Quick navigation matches</span>
                <Tag>{navigationResults.length} screen{navigationResults.length === 1 ? "" : "s"}</Tag>
              </div>
              <div role="listbox" aria-label="Quick navigation suggestions" className="home-search-results-list">
                {navigationResults.map((item, index) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={activeResult === index}
                    id={`home-navigation-result-${index}`}
                    key={item.key}
                    ref={(node) => { resultRefs.current[index] = node; }}
                    className={`home-search-result${activeResult === index ? " is-active" : ""}`}
                    onMouseEnter={() => setActiveResult(index)}
                    onClick={() => openResult(item)}
                  >
                    <span className="home-search-result-icon" style={{ background: activeResult === index ? BRAND : "#f1f5f9", color: activeResult === index ? "#fff" : BRAND }}>{item.icon}</span>
                    <span className="home-search-result-copy">
                      <span className="home-search-result-title"><Tag color={activeResult === index ? "magenta" : "default"}>{item.searchParent ?? item.label}</Tag>{item.label}</span>
                      {item.searchDescription ? <span className="home-search-result-description">{item.searchDescription}</span> : null}
                    </span>
                    <ArrowRightOutlined className="home-search-result-arrow" />
                  </button>
                ))}
              </div>
              <div className="home-search-results-footer">Press ↑ ↓ to navigate · Enter to open · Esc to close</div>
            </> : <div className="home-search-empty">No matching screens or subcategories found for “{search.trim()}”.</div>}
          </div>
        )}
      </div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          width: "100%",
          maxWidth: screens.md ? (filteredItems.length === 4 ? 460 : 700) : 420,
          gap: screens.md ? 32 : 14,
          justifyContent: "center",
          alignItems: "stretch",
        }}
      >
        {filteredItems.length > 0 ? filteredItems.map((item, index) => (
          <div
            key={item.key}
            className="home-dashboard-card-enter"
            style={{
              animationDelay: `${70 + index * 45}ms`,
              width: screens.md ? 210 : "calc(50% - 7px)",
              minWidth: screens.md ? 210 : 140,
            }}
          >
            <MenuCard
              item={item}
              onClick={() => (onItemClick && !item.searchParent ? onItemClick(item) : navigate(item.path))}
            />
          </div>
        )) : (
          <Text style={{ width: "100%", color: "rgba(255,255,255,0.8)", textAlign: "center" }}>
            No matching modules or pages found
          </Text>
        )}
      </div>
      {children}

      <Flex
        align="center"
        justify="space-between"
        style={{
          position: "absolute",
          left: footerInset,
          right: footerInset,
          bottom: footerInset,
        }}
      >
        {helpPath ? (
          <Button
            type="text"
            className="home-help-btn"
            icon={<QuestionCircleOutlined />}
            onClick={() => navigate(helpPath)}
            style={{
              color: "#ffffff",
              fontWeight: 600,
              paddingInline: 14,
              height: 36,
              borderRadius: 12,
              background: "transparent",
              border: "1px solid rgba(255,255,255,0.24)",
            }}
          >
            Help & Guidelines
          </Button>
        ) : (
          <span />
        )}
      </Flex>
    </Flex>
  );
}

function MenuCard({ item, onClick }) {
  const screens = useBreakpoint();
  const iconSize = screens.md ? 48 : 44;

  return (
    <Card
      hoverable
      onClick={onClick}
      style={{
        borderRadius: 20,
        textAlign: "center",
        border: "1px solid rgba(255,255,255,0.16)",
        background: "rgba(255,255,255,0.10)",
        boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
        transition: "transform 0.25s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.25s ease, background 0.25s ease",
        height: "100%",
      }}
      styles={{
        body: {
          padding: screens.md ? "28px 22px" : "22px 14px",
          height: "100%",
          boxSizing: "border-box",
        },
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = "translateY(-6px)";
        e.currentTarget.style.boxShadow = "0 15px 35px rgba(0,0,0,0.25)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = "translateY(0)";
        e.currentTarget.style.boxShadow = "0 10px 30px rgba(0,0,0,0.15)";
      }}
    >
      <Flex
        vertical
        align="center"
        justify="center"
        gap={16}
        style={{ height: "100%" }}
      >
        <Flex
          align="center"
          justify="center"
          style={{
            width: iconSize,
            height: iconSize,
            borderRadius: 13,
            background: item.color || BRAND,
            fontSize: screens.md ? 20 : 18,
            color: "#fff",
            flexShrink: 0,
            boxShadow: `0 8px 20px ${item.color || BRAND}44`,
          }}
        >
          {item.icon}
        </Flex>

        <Flex vertical align="center" justify="center" gap={4}>
          {item.searchParent && (
            <Text style={{ color: "rgba(255,255,255,0.68)", fontSize: 11, lineHeight: 1.1 }}>
              {item.searchParent}
            </Text>
          )}
          <Text
            strong
            style={{
              color: "#fff",
              display: "block",
              lineHeight: 1.2,
              textShadow: "0 2px 4px rgba(0,0,0,0.3)",
            }}
          >
            {item.label}
          </Text>
        </Flex>
      </Flex>
    </Card>
  );
}
