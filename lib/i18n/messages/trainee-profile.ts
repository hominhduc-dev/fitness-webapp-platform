export const traineeProfileMessages = {
  vi: {
    tabs: ["Chung", "Tiến độ", "Ăn uống", "Nhật ký", "AI"],
    assign: (name: string) => `Chọn giáo án chưa giao cho ${name}.`,
    noAvailable: "Chưa có giáo án trống. Bạn có thể tạo hoặc nhân bản giáo án trong thư viện.",
    remove: "Gỡ giáo án?",
    confirm: (name: string, program: string) => `Gỡ “${program}” khỏi lịch tập của ${name}?`,
    removed: (name: string) => `Đã gỡ “${name}”.`,
    noClipboard: "Không thể sao chép. Hãy chọn địa chỉ email để sao chép thủ công.",
  },
  en: {
    tabs: ["Home", "Stats", "Meals", "Logs", "AI"],
    assign: (name: string) => `Choose an available program for ${name}.`,
    noAvailable: "No programs are available. Create or duplicate one in the library.",
    remove: "Remove program?",
    confirm: (name: string, program: string) => `Remove “${program}” from ${name}’s schedule?`,
    removed: (name: string) => `Removed “${name}”.`,
    noClipboard: "Could not copy. Select the email address to copy it manually.",
  },
}
