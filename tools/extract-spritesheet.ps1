param(
  [Parameter(Mandatory=$true)][string]$InputPath,
  [Parameter(Mandatory=$true)][string]$OutputPath,
  [Parameter(Mandatory=$true)][int]$Cols,
  [Parameter(Mandatory=$true)][int]$Rows,
  [int]$MaxOutWidth = 1200,
  [int]$WhiteThreshold = 236,
  [int]$ChromaMax = 26,
  [switch]$CleanInteriorWhite,
  [int]$InteriorWhiteThreshold = 240,
  [int]$InteriorChromaMax = 16,
  [string]$SkipInteriorCells = "",
  [switch]$CleanInPlace
)

Add-Type -AssemblyName System.Drawing

if (-not ("CartoSheetExtractorV2" -as [type])) {
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class CartoSheetExtractorV2 {
    private static bool IsNearWhitePixel(byte[] bytes, int off, int whiteThresh, int chromaMax) {
        int b = bytes[off], gg = bytes[off + 1], r = bytes[off + 2];
        int mn = Math.Min(r, Math.Min(gg, b));
        int mx = Math.Max(r, Math.Max(gg, b));
        return mn >= whiteThresh && (mx - mn) <= chromaMax;
    }

    private static HashSet<string> ParseSkipSet(string csv) {
        var set = new HashSet<string>();
        if (string.IsNullOrWhiteSpace(csv)) return set;
        foreach (var part in csv.Split(';')) {
            var p = part.Trim();
            if (!string.IsNullOrEmpty(p)) set.Add(p);
        }
        return set;
    }

    private static void CleanInteriorRegions(byte[] bytes, int stride, int w, int h, int cols, int rows, int whiteThresh, int chromaMax, string skipCsv) {
        var skip = ParseSkipSet(skipCsv);
        for (int r = 0; r < rows; r++) {
            int cy0 = (int)Math.Floor(r * h / (double)rows);
            int cy1 = Math.Min(h - 1, (int)Math.Floor((r + 1) * h / (double)rows) - 1);
            for (int c = 0; c < cols; c++) {
                if (skip.Contains(c + "," + r)) continue;
                int cx0 = (int)Math.Floor(c * w / (double)cols);
                int cx1 = Math.Min(w - 1, (int)Math.Floor((c + 1) * w / (double)cols) - 1);
                int cw = cx1 - cx0 + 1;
                int ch = cy1 - cy0 + 1;
                var visited = new bool[cw * ch];
                var q = new Queue<int>();

                for (int ly = 0; ly < ch; ly++) {
                    int wy = cy0 + ly;
                    for (int lx = 0; lx < cw; lx++) {
                        int vIdx = ly * cw + lx;
                        if (visited[vIdx]) continue;
                        int wx = cx0 + lx;
                        int off = wy * stride + wx * 4;
                        if (bytes[off + 3] < 20) continue;
                        if (!IsNearWhitePixel(bytes, off, whiteThresh, chromaMax)) continue;

                        // Connected component flood-fill of interior near-white pocket
                        var comp = new List<int>();
                        visited[vIdx] = true;
                        q.Enqueue(vIdx);
                        bool hasOpaque = false;
                        while (q.Count > 0) {
                            int cur = q.Dequeue();
                            comp.Add(cur);
                            int px = cur % cw, py = cur / cw;
                            int gOff = (cy0 + py) * stride + (cx0 + px) * 4;
                            if (bytes[gOff + 3] > 20) hasOpaque = true;

                            int[] dxs = { -1, 1, 0, 0 };
                            int[] dys = { 0, 0, -1, 1 };
                            for (int k = 0; k < 4; k++) {
                                int nx = px + dxs[k], ny = py + dys[k];
                                if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
                                int nIdx = ny * cw + nx;
                                if (visited[nIdx]) continue;
                                int nOff = (cy0 + ny) * stride + (cx0 + nx) * 4;
                                if (bytes[nOff + 3] > 20 && IsNearWhitePixel(bytes, nOff, whiteThresh, chromaMax)) {
                                    visited[nIdx] = true;
                                    q.Enqueue(nIdx);
                                }
                            }
                        }

                        // Clear enclosed near-white regions (>= 6 pixels so tiny specular dots survive)
                        if (hasOpaque && comp.Count >= 6) {
                            var cleared = new HashSet<int>(comp);
                            foreach (int cur in comp) {
                                int px = cur % cw, py = cur / cw;
                                int gOff = (cy0 + py) * stride + (cx0 + px) * 4;
                                bytes[gOff] = 0; bytes[gOff + 1] = 0; bytes[gOff + 2] = 0; bytes[gOff + 3] = 0;
                            }
                            // Soft edge anti-alias along newly cleared boundary
                            foreach (int cur in comp) {
                                int px = cur % cw, py = cur / cw;
                                int[] dxs = { -1, 1, 0, 0 };
                                int[] dys = { 0, 0, -1, 1 };
                                for (int k = 0; k < 4; k++) {
                                    int nx = px + dxs[k], ny = py + dys[k];
                                    if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
                                    int nIdx = ny * cw + nx;
                                    if (cleared.Contains(nIdx)) continue;
                                    int nOff = (cy0 + ny) * stride + (cx0 + nx) * 4;
                                    if (bytes[nOff + 3] > 40) {
                                        int bl = bytes[nOff], gg = bytes[nOff + 1], rd = bytes[nOff + 2];
                                        double lum = (rd + gg + bl) / 3.0;
                                        if (lum > 205) {
                                            int alpha = Math.Max(70, Math.Min((int)bytes[nOff + 3], (int)((255.0 - lum) * 3.8)));
                                            bytes[nOff + 3] = (byte)alpha;
                                            bytes[nOff] = (byte)Math.Max(0, bl - 16);
                                            bytes[nOff + 1] = (byte)Math.Max(0, gg - 16);
                                            bytes[nOff + 2] = (byte)Math.Max(0, rd - 16);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    public static string Process(
        string inputPath,
        string outputPath,
        int cols,
        int rows,
        int maxOutW,
        int whiteThresh,
        int chromaMax,
        bool cleanInterior,
        int interiorWhiteThresh,
        int interiorChromaMax,
        string skipInteriorCells,
        bool cleanInPlace
    ) {
        int w, h;
        byte[] bytes;
        int stride;
        using (var src = new Bitmap(inputPath)) {
            w = cleanInPlace ? src.Width : Math.Min(maxOutW, src.Width);
            h = cleanInPlace ? src.Height : Math.Max(1, (int)Math.Round(src.Height * (w / (double)src.Width)));
            using (var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
                using (var g = Graphics.FromImage(bmp)) {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.DrawImage(src, 0, 0, w, h);
                }
                var data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
                stride = data.Stride;
                bytes = new byte[stride * h];
                Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);

                if (!cleanInPlace) {
                    var isBg = new bool[w * h];
                    var q = new Queue<int>();

                    Action<int, int> enqueue = (x, y) => {
                        if (x < 0 || y < 0 || x >= w || y >= h) return;
                        int idx = y * w + x;
                        if (isBg[idx]) return;
                        int off = y * stride + x * 4;
                        if (IsNearWhitePixel(bytes, off, whiteThresh, chromaMax)) {
                            isBg[idx] = true;
                            q.Enqueue(idx);
                        }
                    };

                    for (int r = 0; r < rows; r++) {
                        int y0 = (int)Math.Floor(r * h / (double)rows);
                        int y1 = Math.Min(h - 1, (int)Math.Floor((r + 1) * h / (double)rows) - 1);
                        for (int c = 0; c < cols; c++) {
                            int x0 = (int)Math.Floor(c * w / (double)cols);
                            int x1 = Math.Min(w - 1, (int)Math.Floor((c + 1) * w / (double)cols) - 1);
                            for (int x = x0; x <= x1; x++) { enqueue(x, y0); enqueue(x, y1); }
                            for (int y = y0; y <= y1; y++) { enqueue(x0, y); enqueue(x1, y); }
                        }
                    }

                    while (q.Count > 0) {
                        int idx = q.Dequeue();
                        int cx = idx % w, cy = idx / w;
                        enqueue(cx + 1, cy);
                        enqueue(cx - 1, cy);
                        enqueue(cx, cy + 1);
                        enqueue(cx, cy - 1);
                    }

                    for (int y = 0; y < h; y++) {
                        for (int x = 0; x < w; x++) {
                            int idx = y * w + x;
                            int off = y * stride + x * 4;
                            if (isBg[idx]) {
                                bytes[off] = 0; bytes[off + 1] = 0; bytes[off + 2] = 0; bytes[off + 3] = 0;
                            } else {
                                bool adj = (x > 0 && isBg[idx - 1]) || (x < w - 1 && isBg[idx + 1]) || (y > 0 && isBg[idx - w]) || (y < h - 1 && isBg[idx + w]);
                                if (adj) {
                                    int b = bytes[off], gg = bytes[off + 1], r = bytes[off + 2];
                                    double lum = (r + gg + b) / 3.0;
                                    if (lum > 205) {
                                        int alpha = Math.Max(70, Math.Min(255, (int)((255.0 - lum) * 3.8)));
                                        bytes[off + 3] = (byte)alpha;
                                        bytes[off] = (byte)Math.Max(0, b - 18);
                                        bytes[off + 1] = (byte)Math.Max(0, gg - 18);
                                        bytes[off + 2] = (byte)Math.Max(0, r - 18);
                                    }
                                }
                            }
                        }
                    }
                }

                if (cleanInterior || cleanInPlace) {
                    CleanInteriorRegions(bytes, stride, w, h, cols, rows, interiorWhiteThresh, interiorChromaMax, skipInteriorCells);
                }

                Marshal.Copy(bytes, 0, data.Scan0, bytes.Length);
                bmp.UnlockBits(data);
                var tmpOut = outputPath + ".tmp.png";
                Directory.CreateDirectory(Path.GetDirectoryName(outputPath));
                bmp.Save(tmpOut, ImageFormat.Png);
            }
        }

        if (File.Exists(outputPath)) File.Delete(outputPath);
        File.Move(outputPath + ".tmp.png", outputPath);

        // Compute tight opaque rects per cell on final cleaned buffer
        var rects = new List<string>();
        using (var chk = new Bitmap(outputPath)) {
            int cwFull = chk.Width, chFull = chk.Height;
            var d = chk.LockBits(new Rectangle(0, 0, cwFull, chFull), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            byte[] b2 = new byte[d.Stride * chFull];
            Marshal.Copy(d.Scan0, b2, 0, b2.Length);
            for (int r = 0; r < rows; r++) {
                int cy0 = (int)Math.Floor(r * chFull / (double)rows);
                int cy1 = Math.Min(chFull - 1, (int)Math.Floor((r + 1) * chFull / (double)rows) - 1);
                for (int c = 0; c < cols; c++) {
                    int cx0 = (int)Math.Floor(c * cwFull / (double)cols);
                    int cx1 = Math.Min(cwFull - 1, (int)Math.Floor((c + 1) * cwFull / (double)cols) - 1);
                    int minX = cx1, minY = cy1, maxX = cx0, maxY = cy0;
                    bool any = false;
                    for (int y = cy0; y <= cy1; y++) {
                        for (int x = cx0; x <= cx1; x++) {
                            if (b2[y * d.Stride + x * 4 + 3] > 20) {
                                any = true;
                                if (x < minX) minX = x;
                                if (y < minY) minY = y;
                                if (x > maxX) maxX = x;
                                if (y > maxY) maxY = y;
                            }
                        }
                    }
                    if (!any) {
                        rects.Add("[" + cx0 + "," + cy0 + "," + (cx1 - cx0 + 1) + "," + (cy1 - cy0 + 1) + "]");
                    } else {
                        int pad = 2;
                        int rx = Math.Max(0, minX - pad);
                        int ry = Math.Max(0, minY - pad);
                        int rw = Math.Min(cwFull - rx, (maxX - minX + 1) + pad * 2);
                        int rh = Math.Min(chFull - ry, (maxY - minY + 1) + pad * 2);
                        rects.Add("[" + rx + "," + ry + "," + rw + "," + rh + "]");
                    }
                }
            }
            chk.UnlockBits(d);
        }
        return "{\"width\":" + w + ",\"height\":" + h + ",\"rects\":[" + string.Join(",", rects) + "]}";
    }
}
"@
}

[CartoSheetExtractorV2]::Process(
  $InputPath,
  $OutputPath,
  $Cols,
  $Rows,
  $MaxOutWidth,
  $WhiteThreshold,
  $ChromaMax,
  [bool]$CleanInteriorWhite,
  $InteriorWhiteThreshold,
  $InteriorChromaMax,
  $SkipInteriorCells,
  [bool]$CleanInPlace
)
