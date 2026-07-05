/**
 * InfiniteGrid - Panning image grid with infinite scroll in all directions
 *
 * Pan offset applied via a single GPU transform. React only re-renders when
 * the visible cell window changes, not on every scroll frame.
 */

import * as React from "react";
import { supabase, type Tool } from "./lib/supabase";

interface SelectedImage {
  url: string;
  row: number;
  col: number;
  tool?: Tool;
}

interface InfiniteGridProps {
  onImageClick?: (imageData: SelectedImage) => void;
  animationType?: "default" | "polkadot" | "disabled";
  disableCustomScroll?: boolean;
  selectedCategory?: string;
  searchQuery?: string;
}

interface GridBounds {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

const CELL_SIZE = 200;
const PADDING_X = 80;
const PADDING_Y = 80;
const STRIDE_X = CELL_SIZE + PADDING_X;
const STRIDE_Y = CELL_SIZE + PADDING_Y;
const OVERSCAN = 2;

function positiveMod(value: number, mod: number) {
  return ((value % mod) + mod) % mod;
}

function computeBounds(
  scrollX: number,
  scrollY: number,
  width: number,
  height: number,
): GridBounds {
  return {
    startCol: Math.floor(scrollX / STRIDE_X) - OVERSCAN,
    endCol: Math.ceil((scrollX + width) / STRIDE_X) + OVERSCAN,
    startRow: Math.floor(scrollY / STRIDE_Y) - OVERSCAN,
    endRow: Math.ceil((scrollY + height) / STRIDE_Y) + OVERSCAN,
  };
}

function boundsEqual(a: GridBounds, b: GridBounds) {
  return (
    a.startRow === b.startRow &&
    a.endRow === b.endRow &&
    a.startCol === b.startCol &&
    a.endCol === b.endCol
  );
}

interface GridCellProps {
  row: number;
  col: number;
  imageUrl: string;
  tool?: Tool;
  isAnimated: boolean;
  animationType: InfiniteGridProps["animationType"];
  onImageClick?: (imageData: SelectedImage) => void;
}

const GridCell = React.memo(function GridCell({
  row,
  col,
  imageUrl,
  tool,
  isAnimated,
  animationType,
  onImageClick,
}: GridCellProps) {
  return (
    <div
      className="grid-cell cursor-pointer"
      style={{
        position: "absolute",
        left: col * STRIDE_X + PADDING_X / 2,
        top: row * STRIDE_Y + PADDING_Y / 2,
        width: CELL_SIZE,
        height: CELL_SIZE,
        borderRadius: 8,
        overflow: "hidden",
        boxShadow: "0 2px 8px rgba(0,0,0,0.1)",
        transform: `scale(${isAnimated ? 1 : 0})`,
        opacity: isAnimated ? 1 : 0,
        filter: isAnimated ? "blur(0px)" : "blur(8px)",
        transition:
          animationType === "disabled"
            ? "none"
            : animationType === "polkadot"
              ? "transform 0.3s cubic-bezier(0.68, -0.55, 0.265, 1.55), opacity 0.3s cubic-bezier(0.68, -0.55, 0.265, 1.55), filter 0.3s cubic-bezier(0.68, -0.55, 0.265, 1.55)"
              : "transform 0.6s cubic-bezier(0.175, 0.885, 0.32, 1), opacity 0.6s cubic-bezier(0.175, 0.885, 0.32, 1), filter 0.6s cubic-bezier(0.175, 0.885, 0.32, 1)",
        willChange: isAnimated ? "auto" : "transform, opacity, filter",
      }}
      onClick={() => {
        if (onImageClick && isAnimated) {
          onImageClick({ url: imageUrl, row, col, tool });
        }
      }}
    >
      <img
        src={imageUrl}
        alt={tool?.name || `Cell ${row}, ${col}`}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
          pointerEvents: "none",
        }}
        draggable={false}
        loading="lazy"
      />
    </div>
  );
});

export default function InfiniteGrid({
  onImageClick,
  animationType = "default",
  disableCustomScroll = false,
  selectedCategory = "all",
  searchQuery = "",
}: InfiniteGridProps) {
  const [isDarkMode, setIsDarkMode] = React.useState(
    document.documentElement.classList.contains("dark"),
  );
  const [animatedCells, setAnimatedCells] = React.useState(new Set<string>());
  const [viewport, setViewport] = React.useState({ width: 0, height: 0 });
  const [gridBounds, setGridBounds] = React.useState<GridBounds>({
    startRow: -OVERSCAN,
    endRow: OVERSCAN,
    startCol: -OVERSCAN,
    endCol: OVERSCAN,
  });
  const [isDragging, setIsDragging] = React.useState(false);

  const parentRef = React.useRef<HTMLDivElement>(null);
  const worldRef = React.useRef<HTMLDivElement>(null);
  const scrollRef = React.useRef({ x: 0, y: 0 });
  const boundsRef = React.useRef(gridBounds);
  const viewportRef = React.useRef(viewport);
  const animatedCellsRef = React.useRef(animatedCells);
  const rafRef = React.useRef<number | null>(null);
  const timeoutsRef = React.useRef(
    new Map<string, ReturnType<typeof setTimeout>>(),
  );
  const dragRef = React.useRef({
    active: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
  });

  const [tools, setTools] = React.useState<Tool[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [, setError] = React.useState<string | null>(null);

  viewportRef.current = viewport;
  boundsRef.current = gridBounds;
  animatedCellsRef.current = animatedCells;

  React.useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDarkMode(document.documentElement.classList.contains("dark"));
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    const fetchTools = async () => {
      try {
        setIsLoading(true);
        const { data, error } = await supabase
          .from("tools")
          .select("*")
          .order("created_at", { ascending: false });

        if (error) throw error;

        setTools(data || []);
        setError(null);
      } catch (err) {
        console.error("Error fetching tools:", err);
        setError(err instanceof Error ? err.message : "Failed to fetch tools");
      } finally {
        setIsLoading(false);
      }
    };

    fetchTools();
  }, []);

  const applyTransform = React.useCallback(() => {
    const world = worldRef.current;
    if (!world) return;
    const { x, y } = scrollRef.current;
    world.style.transform = `translate3d(${-x}px, ${-y}px, 0)`;
  }, []);

  const syncGridBounds = React.useCallback(() => {
    const { width, height } = viewportRef.current;
    if (width === 0 || height === 0) return;

    const next = computeBounds(
      scrollRef.current.x,
      scrollRef.current.y,
      width,
      height,
    );

    if (boundsEqual(boundsRef.current, next)) return;

    boundsRef.current = next;
    setGridBounds(next);
  }, []);

  const schedulePanUpdate = React.useCallback(() => {
    if (rafRef.current !== null) return;

    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      applyTransform();
      syncGridBounds();
    });
  }, [applyTransform, syncGridBounds]);

  React.useEffect(() => {
    const container = parentRef.current;
    if (!container) return;

    const updateViewport = () => {
      const next = {
        width: container.clientWidth,
        height: container.clientHeight,
      };
      viewportRef.current = next;
      setViewport(next);

      const bounds = computeBounds(
        scrollRef.current.x,
        scrollRef.current.y,
        next.width,
        next.height,
      );
      boundsRef.current = bounds;
      setGridBounds(bounds);
      applyTransform();
    };

    updateViewport();
    const observer = new ResizeObserver(updateViewport);
    observer.observe(container);

    return () => observer.disconnect();
  }, [applyTransform]);

  const filteredTools = React.useMemo(() => {
    let filtered = tools;

    if (selectedCategory !== "all") {
      filtered = filtered.filter(
        (tool) =>
          tool.category?.toLowerCase() === selectedCategory.toLowerCase(),
      );
    }

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      filtered = filtered.filter(
        (tool) =>
          tool.name.toLowerCase().includes(query) ||
          tool.description?.toLowerCase().includes(query) ||
          tool.tags?.some((tag) => tag.toLowerCase().includes(query)),
      );
    }

    return filtered;
  }, [tools, selectedCategory, searchQuery]);

  const getToolForCell = React.useCallback(
    (row: number, col: number): { imageUrl: string; tool?: Tool } | null => {
      if (isLoading || filteredTools.length === 0) return null;

      const index = positiveMod(row * 97 + col * 31, filteredTools.length);
      const tool = filteredTools[index];
      return { imageUrl: tool.image_link, tool };
    },
    [filteredTools, isLoading],
  );

  const visibleCells = React.useMemo(() => {
    const cells: Array<{
      key: string;
      row: number;
      col: number;
      imageUrl: string;
      tool?: Tool;
    }> = [];

    for (let row = gridBounds.startRow; row <= gridBounds.endRow; row++) {
      for (let col = gridBounds.startCol; col <= gridBounds.endCol; col++) {
        const cellData = getToolForCell(row, col);
        if (!cellData) continue;
        cells.push({
          key: `${row}-${col}`,
          row,
          col,
          imageUrl: cellData.imageUrl,
          tool: cellData.tool,
        });
      }
    }

    return cells;
  }, [gridBounds, getToolForCell]);

  const visibleCellKeys = React.useMemo(
    () => new Set(visibleCells.map((cell) => cell.key)),
    [visibleCells],
  );

  React.useEffect(() => {
    const currentTimeouts = timeoutsRef.current;
    currentTimeouts.forEach((timeout, cellKey) => {
      if (!visibleCellKeys.has(cellKey)) {
        clearTimeout(timeout);
        currentTimeouts.delete(cellKey);
      }
    });

    const cellsToAnimate = Array.from(visibleCellKeys).filter(
      (cellKey) =>
        !currentTimeouts.has(cellKey) &&
        !animatedCellsRef.current.has(cellKey),
    );

    if (cellsToAnimate.length === 0) return;

    if (animationType === "disabled") {
      setAnimatedCells((prev) => {
        const next = new Set(prev);
        cellsToAnimate.forEach((cellKey) => next.add(cellKey));
        return next;
      });
      return;
    }

    const { x, y } = scrollRef.current;
    const { width, height } = viewportRef.current;
    const centerRow =
      Math.floor(y / STRIDE_Y) + Math.floor(height / STRIDE_Y / 2);
    const centerCol =
      Math.floor(x / STRIDE_X) + Math.floor(width / STRIDE_X / 2);

    if (animationType === "polkadot") {
      cellsToAnimate.sort((a, b) => {
        const [aRow, aCol] = a.split("-").map(Number);
        const [bRow, bCol] = b.split("-").map(Number);

        const aDist = Math.abs(aRow - centerRow) + Math.abs(aCol - centerCol);
        const bDist = Math.abs(bRow - centerRow) + Math.abs(bCol - centerCol);
        const aRandom = (aRow * 13 + aCol * 17) % 7;
        const bRandom = (bRow * 13 + bCol * 17) % 7;

        return aDist + aRandom - (bDist + bRandom);
      });
    }

    cellsToAnimate.forEach((cellKey, index) => {
      const delay =
        animationType === "polkadot"
          ? index * 30 + Math.random() * 15
          : index * 15;

      const timeout = setTimeout(() => {
        setAnimatedCells((prev) => new Set(prev).add(cellKey));
        currentTimeouts.delete(cellKey);
      }, delay);

      currentTimeouts.set(cellKey, timeout);
    });
  }, [visibleCellKeys, animationType]);

  React.useEffect(() => {
    setAnimatedCells(new Set());
  }, [filteredTools.length, selectedCategory, searchQuery]);

  React.useEffect(() => {
    const timeouts = timeoutsRef.current;
    return () => {
      timeouts.forEach((timeout) => clearTimeout(timeout));
      timeouts.clear();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    const container = parentRef.current;
    if (!container || disableCustomScroll) return;

    const panBy = (deltaX: number, deltaY: number) => {
      scrollRef.current.x += deltaX;
      scrollRef.current.y += deltaY;
      schedulePanUpdate();
    };

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      panBy(event.deltaX, event.deltaY);
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;

      dragRef.current = {
        active: true,
        pointerId: event.pointerId,
        lastX: event.clientX,
        lastY: event.clientY,
      };
      setIsDragging(true);
      container.setPointerCapture(event.pointerId);
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (
        !dragRef.current.active ||
        dragRef.current.pointerId !== event.pointerId
      ) {
        return;
      }

      const deltaX = event.clientX - dragRef.current.lastX;
      const deltaY = event.clientY - dragRef.current.lastY;

      dragRef.current.lastX = event.clientX;
      dragRef.current.lastY = event.clientY;

      panBy(-deltaX, -deltaY);
    };

    const stopDragging = (event: PointerEvent) => {
      if (
        !dragRef.current.active ||
        dragRef.current.pointerId !== event.pointerId
      ) {
        return;
      }

      dragRef.current.active = false;
      dragRef.current.pointerId = -1;
      setIsDragging(false);
      container.releasePointerCapture(event.pointerId);
    };

    container.addEventListener("wheel", handleWheel, { passive: false });
    container.addEventListener("pointerdown", handlePointerDown);
    container.addEventListener("pointermove", handlePointerMove);
    container.addEventListener("pointerup", stopDragging);
    container.addEventListener("pointercancel", stopDragging);

    return () => {
      container.removeEventListener("wheel", handleWheel);
      container.removeEventListener("pointerdown", handlePointerDown);
      container.removeEventListener("pointermove", handlePointerMove);
      container.removeEventListener("pointerup", stopDragging);
      container.removeEventListener("pointercancel", stopDragging);
    };
  }, [disableCustomScroll, schedulePanUpdate]);

  return (
    <div className="h-dvh w-dvw flex justify-center items-center">
      {isLoading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center z-20 pointer-events-none">
          <div className="w-12 h-12 border-4 border-gray-300 dark:border-gray-700 border-t-gray-900 dark:border-t-white rounded-full animate-spin"></div>
          <div className="mt-4 text-gray-600 dark:text-gray-400 text-sm">
            Loading tools...
          </div>
        </div>
      )}

      {!isLoading && filteredTools.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
          <div className="text-center">
            <div className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
              Can't find what you're looking for?
            </div>
            <div className="text-gray-600 dark:text-gray-400 mb-6">
              {searchQuery
                ? `No results for "${searchQuery}"`
                : "No tools in this category"}
            </div>
            <button
              onClick={() => {
                window.location.href = "/submit";
              }}
              className="px-6 py-3 bg-black dark:bg-white dark:text-black text-white rounded-full font-semibold hover:bg-gray-800 dark:hover:bg-gray-200 transition-colors pointer-events-auto"
            >
              Request a Thing
            </button>
          </div>
        </div>
      )}

      <div
        ref={parentRef}
        className="infinite-grid-canvas h-full w-full overflow-hidden select-none"
        style={{
          touchAction: "none",
          cursor: isDragging ? "grabbing" : "grab",
          backgroundColor: isDarkMode ? "#000000" : "#FAFAFA",
          boxShadow: isDarkMode
            ? "0 4px 20px rgba(255,255,255,0.05)"
            : "0 4px 20px rgba(0,0,0,0.08)",
          position: "relative",
          transition: "background-color 0.15s ease, box-shadow 0.15s ease",
        }}
      >
        <div
          ref={worldRef}
          style={{
            position: "absolute",
            inset: 0,
            willChange: "transform",
          }}
        >
          {visibleCells.map(({ key, row, col, imageUrl, tool }) => (
            <GridCell
              key={key}
              row={row}
              col={col}
              imageUrl={imageUrl}
              tool={tool}
              isAnimated={animatedCells.has(key)}
              animationType={animationType}
              onImageClick={onImageClick}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
