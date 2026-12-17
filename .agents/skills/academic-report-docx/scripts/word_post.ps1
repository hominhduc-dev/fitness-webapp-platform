param(
  [string]$Docx = (Join-Path (Get-Location) "docs\report.docx"),
  [string]$Pdf = (Join-Path (Get-Location) "docs\report.pdf")
)
# Cập nhật mục lục / danh mục hình, bảng bằng Word rồi xuất PDF. Word phải đóng file trước khi chạy.
$Docx = (Resolve-Path $Docx).Path
$Pdf = [System.IO.Path]::GetFullPath($Pdf)
$ErrorActionPreference = "Stop"
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open($Docx, $false, $false)
  $doc.Repaginate()
  foreach ($toc in $doc.TablesOfContents) { $toc.Update() }
  $doc.Repaginate()
  foreach ($toc in $doc.TablesOfContents) { $toc.UpdatePageNumbers() }
  foreach ($toc in $doc.TablesOfContents) { $toc.Range.Font.Name = "Times New Roman" }
  $doc.Fields.Update() | Out-Null
  $doc.Save()
  $doc.ExportAsFixedFormat($Pdf, 17)
  "pages: " + $doc.ComputeStatistics(2)
  "tables: " + $doc.Tables.Count + ", tocs: " + $doc.TablesOfContents.Count + ", images: " + $doc.InlineShapes.Count
  $doc.Close()
} finally {
  $word.Quit()
  [System.Runtime.Interopservices.Marshal]::ReleaseComObject($word) | Out-Null
}
