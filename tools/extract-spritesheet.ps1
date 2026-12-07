param(
  [Parameter(Mandatory=$true)][string]$InputPath,
  [Parameter(Mandatory=$true)][string]$OutputPath,
  [Parameter(Mandatory=$true)][int]$Cols,
  [Parameter(Mandatory=$true)][int]$Rows,
  [int]$MaxOutWidth = 1200,
  [int]$WhiteThreshold = 236,
  [int]$ChromaMax = 26
)

Add-Type -AssemblyName System.Drawing

if (-not ("CartoSheetExtractor" -as [type])) {
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class CartoSheetExtractor {
    public static string Process(string inputPath, string outputPath, int cols, int rows, int maxOutW, int whiteThresh, int chromaMax) {
        int w, h;
        byte[] bytes;
        int stride;
        using (var src = new Bitmap(inputPath)) {
            w = Math.Min(maxOutW, src.Width);
            h = Math.Max(1, (int)Math.Round(src.Height * (w / (double)src.Width)));
            using (var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
                using (var g = Graphics.FromImage(bmp)) {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.DrawImage(src, 0, 0, w, h);
                }
                var data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
                stride = data.Stride;
                bytes = new byte[stride * h];
                Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);

                var isBg = new bool[w * h];
                var q = new Queue<int>();

                Func<int, int, bool> isNearWhite = (x, y) => {
                    int off = y * stride + x * 4;
                    int b = bytes[off], gg = bytes[off + 1], r = bytes[off + 2];
                    int mn = Math.Min(r, Math.Min(gg, b));
                    int mx = Math.Max(r, Math.Max(gg, b));
                    return mn >= whiteThresh && (mx - mn) <= chromaMax;
                };

                Action<int, int> enqueue = (x, y) => {
                    if (x < 0 || y < 0 || x >= w || y >= h) return;
                    int idx = y * w + x;
                    if (isBg[idx]) return;
                    if (isNearWhite(x, y)) { isBg[idx] = true; q.Enqueue(idx); }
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

                Marshal.Copy(bytes, 0, data.Scan0, bytes.Length);
                bmp.UnlockBits(data);
                Directory.CreateDirectory(Path.GetDirectoryName(outputPath));
                bmp.Save(outputPath, ImageFormat.Png);
            }
        }

        var rects = new List<string>();
        for (int r = 0; r < rows; r++) {
            int cy0 = (int)Math.Floor(r * h / (double)rows);
            int cy1 = Math.Min(h - 1, (int)Math.Floor((r + 1) * h / (double)rows) - 1);
            for (int c = 0; c < cols; c++) {
                int cx0 = (int)Math.Floor(c * w / (double)cols);
                int cx1 = Math.Min(w - 1, (int)Math.Floor((c + 1) * w / (double)cols) - 1);
                int minX = cx1, minY = cy1, maxX = cx0, maxY = cy0;
                bool any = false;
                for (int y = cy0; y <= cy1; y++) {
                    for (int x = cx0; x <= cx1; x++) {
                        if (bytes[y * stride + x * 4 + 3] > 20) {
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
                    int rw = Math.Min(w - rx, (maxX - minX + 1) + pad * 2);
                    int rh = Math.Min(h - ry, (maxY - minY + 1) + pad * 2);
                    rects.Add("[" + rx + "," + ry + "," + rw + "," + rh + "]");
                }
            }
        }
        return "{\"width\":" + w + ",\"height\":" + h + ",\"rects\":[" + string.Join(",", rects) + "]}";
    }
}
"@
}

[CartoSheetExtractor]::Process($InputPath, $OutputPath, $Cols, $Rows, $MaxOutWidth, $WhiteThreshold, $ChromaMax)
