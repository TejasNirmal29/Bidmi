import React, { useEffect, useMemo, useState } from "react";
import { Button, Card, Col, Input, Modal, Row, Spin, Typography } from "antd";
import {
  ExportOutlined,
  PlayCircleFilled,
  SearchOutlined,
} from "@ant-design/icons";

const { Title, Text } = Typography;

const PLAYLIST_ID = "PLSItEPpZmSw8";
const PLAYLIST_URL =
  "https://youtube.com/playlist?list=PLSItEPpZmSw8&si=Ae8B6g8k_M70lBYq";
const EMBED_URL = `https://www.youtube.com/embed/videoseries?list=${PLAYLIST_ID}`;
const RSS_URL = `https://www.youtube.com/feeds/videos.xml?playlist_id=${PLAYLIST_ID}`;
const RSS_TO_JSON_URL = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(
  RSS_URL
)}`;

const FALLBACK_VIDEOS = [
  {
    id: "overview",
    title: "BidMI - Overview | User Guide",
    topic: "overview dashboard home",
    date: "BidMI Guide",
    index: 1,
  },
  {
    id: "signup",
    title: "BidMI - Sign Up & Onboarding | User Guide",
    topic: "signup register onboarding",
    date: "BidMI Guide",
    index: 2,
  },
  {
    id: "create-bid",
    title: "BidMI - Create Bid & RFQ | User Guide",
    topic: "create bid rfq",
    date: "BidMI Guide",
    index: 3,
  },
  {
    id: "all-bids",
    title: "BidMI - All Bids & Quotes | User Guide",
    topic: "all bids quotes comparison",
    date: "BidMI Guide",
    index: 4,
  },
  {
    id: "vendors",
    title: "BidMI - Vendors Module | User Guide",
    topic: "vendors suppliers directory",
    date: "BidMI Guide",
    index: 5,
  },
  {
    id: "purchase-orders",
    title: "BidMI - Purchase Orders | User Guide",
    topic: "purchase orders po",
    date: "BidMI Guide",
    index: 6,
  },
];

function extractVideoId(link = "") {
  try {
    const url = new URL(link);
    return url.searchParams.get("v") || "";
  } catch {
    return "";
  }
}

function formatDate(dateStr) {
  if (!dateStr) return "BidMI Guide";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "BidMI Guide";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function YouTubeVideosPanel() {
  const [search, setSearch] = useState("");
  const [videos, setVideos] = useState(FALLBACK_VIDEOS);
  const [loading, setLoading] = useState(true);
  const [activeVideo, setActiveVideo] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch(RSS_TO_JSON_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.items) || data.items.length === 0) {
          return;
        }
        const mapped = data.items.map((item, idx) => {
          const videoId = extractVideoId(item.link);
          return {
            id: videoId || `yt-${idx}`,
            videoId,
            title: item.title || "BidMI Video Guide",
            topic: item.title || "",
            thumbnail:
              item.thumbnail ||
              (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : ""),
            date: formatDate(item.pubDate),
            index: idx + 1,
          };
        });
        setVideos(mapped);
      })
      .catch(() => {
        // Keep fallback list if YouTube feed is unreachable
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredVideos = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        (v.topic && v.topic.toLowerCase().includes(q))
    );
  }, [search, videos]);

  return (
    <div>
      <Card
        style={{
          borderRadius: 16,
          border: "1px solid #eceef2",
        }}
        styles={{ body: { padding: 20 } }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 20,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: "#701a40",
                color: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 18,
                flexShrink: 0,
              }}
            >
              <PlayCircleFilled />
            </div>
            <div>
              <Title level={5} style={{ margin: 0 }}>
                BidMI video guides
              </Title>
              <Text type="secondary" style={{ fontSize: 13 }}>
                All walkthrough and module guides for BidMI, from the Racca Infotech channel.
              </Text>
            </div>
          </div>
          <Button
            icon={<ExportOutlined />}
            href={PLAYLIST_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{ borderRadius: 10 }}
          >
            View BidMI playlist
          </Button>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 16,
          }}
        >
          <Input
            prefix={<SearchOutlined style={{ color: "#9ca3af" }} />}
            placeholder="Search video guides by topic or module..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            allowClear
            style={{ maxWidth: 320, borderRadius: 10, background: "#f9fafb" }}
          />
          <Text type="secondary" style={{ fontSize: 13 }}>
            Showing {filteredVideos.length} of {videos.length} videos
          </Text>
        </div>

        {loading && (
          <div style={{ textAlign: "center", padding: "12px 0" }}>
            <Spin size="small" />
          </div>
        )}

        <Row gutter={[16, 16]}>
          {filteredVideos.map((video) => (
            <Col xs={24} sm={12} lg={8} key={video.id}>
              <Card
                hoverable
                onClick={() => setActiveVideo(video)}
                style={{
                  borderRadius: 14,
                  border: "1px solid #eceef2",
                  overflow: "hidden",
                }}
                styles={{ body: { padding: 14 } }}
              >
                <div
                  style={{
                    position: "relative",
                    height: 150,
                    borderRadius: 10,
                    overflow: "hidden",
                    background:
                      "linear-gradient(135deg, #4b0d29 0%, #701a40 55%, #8c2452 100%)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    marginBottom: 12,
                  }}
                >
                  {video.thumbnail ? (
                    <img
                      src={video.thumbnail}
                      alt={video.title}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  ) : null}
                  <div
                    style={{
                      position: "absolute",
                      width: 44,
                      height: 44,
                      borderRadius: "50%",
                      background: "#ff0000",
                      color: "#ffffff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 20,
                      boxShadow: "0 4px 12px rgba(0,0,0,0.35)",
                    }}
                  >
                    <PlayCircleFilled />
                  </div>
                </div>
                <Text
                  strong
                  style={{
                    display: "block",
                    fontSize: 14,
                    color: "#111827",
                    marginBottom: 4,
                  }}
                >
                  {video.title}
                </Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {video.date}
                </Text>
              </Card>
            </Col>
          ))}
        </Row>
      </Card>

      <Modal
        open={Boolean(activeVideo)}
        title={activeVideo?.title || "BidMI Video Guide"}
        onCancel={() => setActiveVideo(null)}
        footer={null}
        width={820}
        destroyOnClose
      >
        <div
          style={{
            position: "relative",
            paddingBottom: "56.25%",
            height: 0,
            overflow: "hidden",
            borderRadius: 10,
            background: "#000",
          }}
        >
          <iframe
            src={
              activeVideo?.videoId
                ? `https://www.youtube.com/embed/${activeVideo.videoId}?autoplay=1`
                : activeVideo
                  ? `${EMBED_URL}&index=${activeVideo.index}`
                  : EMBED_URL
            }
            title={activeVideo?.title || "BidMI YouTube Playlist"}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              border: 0,
            }}
          />
        </div>
      </Modal>
    </div>
  );
}
