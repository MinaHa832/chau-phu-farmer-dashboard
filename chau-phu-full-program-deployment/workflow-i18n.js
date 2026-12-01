'use strict';
// Text only: raw enum values, IDs and user evidence remain unchanged.
(function(root){
 const rows=`
WORKFLOW_UNAVAILABLE|공용 업무 기록에 연결할 수 없습니다.|Không kết nối được hồ sơ dùng chung.|Shared workflow records are unavailable.
SESSION_CHANGED|접속 계정이 바뀌었습니다. 다시 확인해 주세요.|Tài khoản đã thay đổi. Vui lòng kiểm tra lại.|The signed-in account changed. Please refresh.
DEMO_READ_ONLY|공개 시연 계정에서는 실제 검증·승인을 저장할 수 없습니다.|Tài khoản trình diễn không được lưu xác minh hoặc phê duyệt thực.|Public demo accounts cannot save live verification or approvals.
WORKFLOW_LOADING|서버 기록을 확인하고 있습니다.|Đang tải hồ sơ máy chủ.|Loading server records.
WORKFLOW_SAVED|검토·증빙을 서버에 저장했습니다.|Đã lưu xét duyệt/chứng từ trên máy chủ.|Review or evidence saved to the server.
WORKFLOW_SUBMITTED|제출됨|Đã nộp|Submitted
WORKFLOW_OPERATOR_STEP|운영자 증빙|Chứng từ vận hành|Operator evidence
WORKFLOW_PLATFORM_STEP|플랫폼 대조|Đối chiếu nền tảng|Platform check
WORKFLOW_MANAGER_STEP|독립 검증|Xác minh độc lập|Independent verification
P0|안전 긴급|Khẩn cấp an toàn|Safety emergency
P1|긴급|Khẩn cấp|Urgent
P2|일반|Thông thường|Normal
P3|계획 검토|Xét kế hoạch|Planning review
INTAKE_HOLD_RECOMMENDED|취수 보류 권고 (실행 기록 아님)|Khuyến nghị tạm dừng lấy nước (không phải lệnh thực thi)|Intake hold recommended (not an executed stop)
MEASUREMENT_REQUIRED|현장 측정 필요|Cần đo hiện trường|Field measurement required
CAUTION|주의·재확인|Thận trọng, kiểm tra lại|Caution; recheck required
ACTUALLY_STOPPED|운영자 중단 기록됨|Đã ghi dừng bởi người vận hành|Operator stop recorded
ACTUALLY_RESUMED|운영자 재개 기록됨|Đã ghi khởi động lại|Operator restart recorded
NO_EXECUTED_STOP_CONFIRMED|확인된 중단 실행 없음|Chưa xác nhận dừng thực tế|No executed stop confirmed
RESUME_REVIEW_READY|재개 검토 완료·운영자 결정 대기|Đã xét khởi động lại; chờ quyết định|Restart review complete; operator decision pending
WORKFLOW_DELIVERY_TITLE|급수 증빙과 독립 검증|Chứng từ cấp nước và xác minh độc lập|Delivery evidence and independent verification
WORKFLOW_DELIVERY_HELP|실제 공급 기록 → 플랫폼 대조 → 제3자 현장 검증 → 협동조합 검토 순서입니다. 미확인은 불이행 확정이 아닙니다.|Ghi thực cấp → đối chiếu nền tảng → xác minh độc lập → hợp tác xã xét duyệt. Chưa xác minh không phải là vi phạm.|Recorded delivery → platform check → independent field review → cooperative review. Unverified does not establish noncompliance.
WORKFLOW_NO_RECORDS|아직 제출된 급수 검증 기록이 없습니다.|Chưa có hồ sơ xác minh cấp nước.|No delivery verification records have been submitted.
WORKFLOW_RECORD_ACTUAL_FIRST|먼저 기존 급수 기록 화면에서 실제 공급량을 저장해 주세요.|Trước tiên lưu lượng thực cấp trong màn hình ghi cấp nước.|First save the actual volume using the existing delivery record form.
WORKFLOW_SUBMIT_OPERATION|기존 급수 기록에 증빙 연결|Gắn chứng từ vào hồ sơ thực cấp|Attach evidence to an existing delivery
WORKFLOW_EXISTING_ACTUAL|수량은 이미 저장된 공급 기록을 서버가 읽습니다. 여기서는 시각과 증빙만 제출합니다.|Máy chủ đọc lượng đã lưu; tại đây chỉ nộp thời gian và chứng từ.|The server reads the saved actual volume. Submit times and evidence here.
WORKFLOW_PLAN|게시 계획|Kế hoạch công bố|Published plan
WORKFLOW_ACTUAL|실제 공급|Thực cấp|Actual delivery
WORKFLOW_DEADLINE|승인 기한|Hạn đã duyệt|Approved deadline
WORKFLOW_STARTED|실제 펌프 가동 시작|Bắt đầu bơm thực tế|Actual pump start
WORKFLOW_STOPPED|실제 펌프 가동 종료|Kết thúc bơm thực tế|Actual pump stop
WORKFLOW_MEASUREMENT|계측 근거|Cơ sở đo|Measurement basis
WORKFLOW_METER|계량기|Đồng hồ đo|Meter
WORKFLOW_FIELD|검증된 현장 계측|Đo hiện trường đã xác minh|Verified field measurement
WORKFLOW_ALTERNATIVE|검증된 대체 근거|Căn cứ thay thế đã xác minh|Verified alternative evidence
WORKFLOW_EVIDENCE_IDS|증빙 번호 (여러 개는 쉼표로 구분)|Mã chứng từ (phân cách bằng dấu phẩy)|Evidence IDs (comma separated)
WORKFLOW_EVIDENCE|검토 근거·증빙 (5자 이상)|Căn cứ và chứng từ (ít nhất 5 ký tự)|Review evidence (at least 5 characters)
WORKFLOW_REVIEW_DETAILS|급수 판정 근거 보기|Xem căn cứ kết luận cấp nước|View delivery decision evidence
WORKFLOW_RECORDED_EVIDENCE|등록된 증빙 번호|Mã chứng từ đã lưu|Recorded evidence IDs
WORKFLOW_RECORDED_REVIEW|독립 검증 근거|Căn cứ xác minh độc lập|Independent verification evidence
WORKFLOW_REVIEW|검토 상태|Trạng thái xét duyệt|Review status
WORKFLOW_ARRIVAL|농지 도달 확인|Xác nhận nước đến ruộng|Field arrival check
WORKFLOW_DISPUTE|급수·수질 분쟁 확인|Kiểm tra tranh chấp cấp nước/chất lượng|Delivery and quality dispute check
WORKFLOW_SAVE_REVIEW|검토 의견 저장|Lưu ý kiến xét duyệt|Save review
WORKFLOW_APPEAL|급수 결과 이의 제출|Phản hồi kết quả cấp nước|Dispute delivery result
WORKFLOW_RESOLUTION_EVIDENCE|분쟁 재확인 증빙|Chứng từ kiểm tra lại tranh chấp|Dispute recheck evidence
WORKFLOW_RESOLVE_DISPUTE|분쟁 재확인 기록|Ghi kiểm tra lại tranh chấp|Record dispute recheck
WORKFLOW_COOP_REVIEW|협동조합 급수이행 검토|Hợp tác xã xét thực hiện cấp nước|Cooperative delivery review
WORKFLOW_COOP_RULE|시즌 전체 의무의 독립 검증이 완료되어야 서버가 접수합니다. 금전 지급 승인은 별도입니다.|Máy chủ chỉ nhận khi mọi nghĩa vụ mùa vụ đã được xác minh độc lập. Phê duyệt thanh toán là bước riêng.|The server requires independent verification of every seasonal obligation. Payment authorization is separate.
WORKFLOW_APPROVED_TERMS_REQUIRED|승인된 시즌·수량·급수 기한이 필요합니다. 과거 계획은 수정하지 않습니다.|Cần mùa vụ, lượng và hạn đã duyệt; không sửa kế hoạch quá khứ.|Approved season, quantities and deadlines are required. Historical plans are preserved.
WORKFLOW_SCHEDULE_TITLE|AWD 계획에 연결된 승인 급수 변경|Thay đổi cấp nước đã duyệt gắn với AWD|Approved delivery changes linked to AWD
WORKFLOW_SCHEDULE_HELP|사건별 원 일정과 승인된 변경 시각을 확인합니다.|Xem lịch gốc và giờ cấp nước điều chỉnh đã duyệt theo hồ sơ.|Compare original and approved delivery times by case.
WORKFLOW_ORIGINAL|원 일정|Lịch gốc|Original time
WORKFLOW_REVISED|승인 변경 일정|Lịch sửa đã duyệt|Approved revised time
WORKFLOW_NO_CHANGES|게시된 일정 변경이 없습니다.|Chưa có thay đổi lịch công bố.|No published schedule changes.
WORKFLOW_BONUS_TITLE|운영자 성과보수 검토 상태|Trạng thái xét thưởng vận hành|Operator bonus review status
WORKFLOW_REVIEW_HISTORY|협동조합 검토 이력 (해당 계획 버전의 기록)|Lịch sử hợp tác xã xét duyệt (theo phiên bản kế hoạch)|Cooperative review history (for the recorded plan version)
WORKFLOW_NO_REVIEWS|아직 저장된 협동조합 검토가 없습니다.|Chưa lưu xét duyệt hợp tác xã.|No cooperative review has been recorded.
DELIVERY_REVIEWED|급수이행 검토 기록됨·정산 별도 심사|Đã ghi xét thực cấp; quyết toán xét riêng|Delivery review recorded; settlement review remains separate
HELD|변경·이의에 따른 검토 보류|Tạm giữ xét do thay đổi/khiếu nại|Review held after a change or dispute
WORKFLOW_NO_PAYMENT|급수이행·신고 검토 상태입니다. 금액 확정·자동 지급 기능이 아닙니다.|Đây là trạng thái xét cấp nước và phản ánh; không chốt tiền hay tự động thanh toán.|Delivery and case review status. This does not finalize amounts or execute payments.
WORKFLOW_BONUS_HOLD|미해결 신고 또는 검증 자료 부족으로 성과보수 검토가 보류됩니다.|Tạm giữ xét thưởng do phản ánh chưa giải quyết hoặc thiếu dữ liệu xác minh.|Bonus review is held for unresolved cases or insufficient verification.
WORKFLOW_BONUS_DELIVERY_HOLD|이 작기에 독립 검증으로 확정된 급수 불이행이 있어 성과보수 검토를 보류합니다.|Tạm giữ xét thưởng vì đã xác minh độc lập việc không thực hiện cấp nước trong mùa vụ này.|Bonus review is held because independent verification confirmed delivery noncompliance this season.
WORKFLOW_BONUS_UNKNOWN|이 계정의 열람 범위로 전체 RMU의 정산 조건을 확정할 수 없습니다. 담당자의 종합 검토가 필요합니다.|Phạm vi tài khoản này không đủ để kết luận điều kiện quyết toán toàn RMU. Cần người phụ trách xét tổng hợp.|This account's scope cannot establish settlement conditions for the whole RMU. A full staff review is required.
WORKFLOW_BONUS_REVIEW|신고 보류 사유 없음. 전체 급수이행·정산 자료의 별도 검토가 필요합니다.|Không còn giữ do phản ánh. Vẫn cần xét toàn bộ cấp nước và hồ sơ quyết toán.|No open case hold. Complete delivery and settlement evidence still requires review.
WORKFLOW_DELIVERY_COUNTS|표시 범위의 이행 검증 완료 기록|Hồ sơ tuân thủ đã xác minh trong phạm vi|Verified compliant records in scope
COMPLIANT|이행 확인|Đã xác nhận tuân thủ|Compliant
NON_COMPLIANT|불이행 확인|Đã xác nhận không tuân thủ|Noncompliant
UNVERIFIED|확인 필요|Cần xác minh|Unverified
NOT_REQUIRED|급수 의무 없음 확인|Đã xác nhận không có nghĩa vụ cấp|No delivery duty confirmed
PENDING_VERIFICATION|검증 대기|Chờ xác minh|Pending verification
VERIFIED|독립 검증 제출|Nộp xác minh độc lập|Independent verification submitted
REMEASURE_REQUIRED|재측정·정정 요청|Yêu cầu đo lại/sửa|Remeasurement or correction required
MATCH_CONFIRMED|계획과 기록 일치 확인|Đã đối chiếu khớp kế hoạch|Plan and record match confirmed
MISMATCH_CONFIRMED|계획과 기록 불일치 확인|Xác nhận không khớp kế hoạch|Plan and record mismatch confirmed
EVIDENCE_INSUFFICIENT|증빙 부족|Thiếu chứng từ|Insufficient evidence
ARRIVED|농지 도달 확인|Xác nhận đến ruộng|Field arrival confirmed
NOT_ARRIVED|농지 미도달 확인|Xác nhận chưa đến ruộng|Nonarrival confirmed
CONTRACT_ALTERNATIVE|계약상 대체 증빙|Chứng từ thay thế theo hợp đồng|Contractual alternative evidence
CLEAR|중대 미해결 분쟁 없음|Không có tranh chấp nghiêm trọng tồn đọng|No open material dispute
DISPUTED|이의·분쟁 확인 필요|Cần xét khiếu nại/tranh chấp|Dispute requires review
REPLAN_REVIEW_REQUIRED|변경 계획 재검토 필요|Cần xét lại kế hoạch sửa|Revised plan requires review
OPERATION_CHANGED|가동기록 변경으로 재검토 필요|Hồ sơ bơm đổi, cần xét lại|Operation changed; review required
PERFORMANCE_HOLD|성과보수 보류|Tạm giữ xét thưởng|Performance hold
NO_OPEN_CASE_HOLD|미해결 신고에 의한 보류 없음|Không giữ do phản ánh tồn đọng|No open case hold
RECEIVED|접수됨|Đã tiếp nhận|Received
TRIAGED|긴급도 검토 완료|Đã phân loại ưu tiên|Triaged
FEASIBILITY_REVIEW|공급 가능성 검토|Xét khả năng cấp|Supply feasibility review
OPERATOR_DECISION|운영 결정 완료|Đã ghi quyết định vận hành|Operator decision recorded
PLAN_CHANGE_PENDING|일정 변경 승인 대기|Chờ duyệt đổi lịch|Schedule change pending
PLAN_PUBLISHED|변경 일정 게시|Đã công bố lịch sửa|Revised schedule published
DELIVERY_IN_PROGRESS|급수이행 확인 중|Đang kiểm tra thực cấp|Delivery under review
DELIVERY_REVIEW|독립 급수 검토|Xét cấp nước độc lập|Independent delivery review
CORRECTIVE_ACTION_REQUIRED|시정 필요|Cần khắc phục|Corrective action required
RESOLVED|해결 확인|Đã xác nhận giải quyết|Resolution confirmed
CLOSED|종료|Đã đóng|Closed
NORMAL|일반|Thông thường|Normal
URGENT|긴급|Khẩn cấp|Urgent
EMERGENCY|안전 긴급|Khẩn cấp an toàn|Safety emergency
WATER_SHORTAGE|급수 부족|Thiếu nước|Water shortage
DELIVERY_DELAY|급수 지연|Chậm cấp nước|Delivery delay
SALINITY_WARNING|염수 경고|Cảnh báo mặn|Salinity warning
REDELIVERY|재급수|Cấp lại|Redelivery
RESCHEDULE|일정 변경|Đổi lịch|Reschedule
CANNOT_SUPPLY|공급 불가|Không thể cấp|Cannot supply
CAUSE_UNVERIFIED|원인 확인 필요|Cần xác minh nguyên nhân|Cause unverified
APPROVAL_REQUIRED|계정 승인 후 이용할 수 있습니다.|Cần phê duyệt tài khoản.|Account approval is required.
AUTH_REQUIRED|로그인이 필요합니다.|Cần đăng nhập.|Sign in is required.
FORBIDDEN|담당 역할·구역의 권한을 확인해 주세요.|Kiểm tra quyền vai trò và khu vực.|Check your role and assigned area.
VERSION_CONFLICT|다른 사용자가 기록을 변경했습니다. 새로 확인해 주세요.|Người khác đã sửa hồ sơ. Vui lòng tải lại.|Another user changed this record. Please refresh.
EVIDENCE_REQUIRED|증빙을 5자 이상 입력해 주세요.|Nhập chứng từ ít nhất 5 ký tự.|Enter at least 5 characters of evidence.
MATCH_NOT_SUPPORTED|승인 수량·기한·계측 자료가 부족하거나 일치하지 않습니다.|Thiếu hoặc không khớp lượng, hạn hay số đo đã duyệt.|Approved volumes, deadlines or measurements are missing or do not match.
SELF_REVIEW_FORBIDDEN|자신의 가동기록을 최종 검증할 수 없습니다.|Không được tự xác minh cuối cùng hồ sơ bơm của mình.|You cannot independently verify your own operation.
DELIVERY_REVIEW_REQUIRED|시즌 전체의 독립 급수이행 검증이 필요합니다.|Cần xác minh độc lập toàn bộ mùa vụ.|Independent verification of all seasonal duties is required.
PLAN_CHANGED|게시 계획이 변경되었습니다. 새 계획을 확인해 주세요.|Kế hoạch công bố đã đổi. Hãy kiểm tra lại.|The published plan changed. Please refresh.
INVALID_INPUT|입력 내용을 확인해 주세요.|Kiểm tra dữ liệu nhập.|Check the entered values.
INVALID_OPERATION_TIMES|가동 시작·종료 시각을 확인해 주세요.|Kiểm tra thời gian bắt đầu và kết thúc.|Check pump start and stop times.
RECORD_REQUIRED|먼저 운영자가 급수 증빙을 제출해야 합니다.|Người vận hành cần nộp chứng từ trước.|The operator must submit delivery evidence first.
OPERATION_EVIDENCE_REQUIRED|먼저 해당 농가·주차의 실제 공급 기록을 저장해 주세요.|Lưu hồ sơ thực cấp đúng nông hộ và tuần trước.|First save an actual delivery for this farm and week.
INVALID_TRANSITION|처리 단계가 변경되었습니다. 최신 기록을 확인해 주세요.|Bước xử lý đã đổi. Hãy tải hồ sơ mới.|The workflow stage changed. Please refresh.
PLAN_METADATA_REQUIRED|먼저 시즌을 명시한 새 승인 계획이 필요합니다.|Cần kế hoạch mới đã duyệt có mùa vụ.|A newly approved plan with a season is required.
PLAN_NOT_FOUND|농가·주차에 대응하는 게시 계획이 없습니다.|Không có kế hoạch công bố khớp nông hộ và tuần.|No published plan matches this farm and week.
PLATFORM_REVIEW_REQUIRED|먼저 플랫폼의 계획·계측 대조가 필요합니다.|Cần nền tảng đối chiếu kế hoạch và số đo trước.|The platform must check the plan and measurements first.
ALREADY_REVIEWED|이미 검토가 저장되어 있습니다.|Đã lưu xét duyệt.|This review is already recorded.
CASE_NOT_FOUND|신고 기록을 찾을 수 없습니다.|Không tìm thấy phản ánh.|Case not found.
CHANNEL_MISMATCH|농가가 선택한 고지 방법을 새로 확인해 주세요.|Kiểm tra lại cách nhận thông báo của nông hộ.|Refresh the farm's notification preference.
CLOSE_BLOCKED|급수 검증·고지·이의 처리가 완료되어야 종료할 수 있습니다.|Cần hoàn tất xác minh cấp, thông báo và khiếu nại trước khi đóng.|Complete delivery verification, notification and dispute handling before closing.
DECISION_EVIDENCE_REQUIRED|운영 결정의 증빙이 필요합니다.|Cần chứng từ quyết định vận hành.|Operating decision evidence is required.
DECISION_MISSING|운영자 결정을 먼저 기록해 주세요.|Ghi quyết định vận hành trước.|Record the operating decision first.
DELIVERY_CONTEXT_REQUIRED|대상 농가·시즌·주차를 확인해 주세요.|Kiểm tra nông hộ, mùa vụ và tuần.|Check the farm, season and week.
DUPLICATE_CASE|같은 신고 번호가 이미 있습니다.|Mã phản ánh đã tồn tại.|This case ID already exists.
DUPLICATE_NOTICE|해당 버전의 고지가 이미 있습니다.|Đã có thông báo cho phiên bản này.|A notice for this version already exists.
INVALID_DEADLINE|요청 시각과 필요 마감시각을 확인해 주세요.|Kiểm tra thời gian yêu cầu và hạn cần nước.|Check the requested time and required deadline.
INVALID_PROXY_SOURCE|전화 또는 종이 접수 출처를 선택해 주세요.|Chọn kênh tiếp nhận điện thoại hoặc giấy.|Choose phone or paper as the proxy intake source.
INVALID_SOURCE|자료 출처를 확인해 주세요.|Kiểm tra nguồn dữ liệu.|Check the evidence source.
LINKED_REQUEST_MISMATCH|연결한 급수 요청의 농가·주차가 일치하지 않습니다.|Nông hộ hoặc tuần của yêu cầu liên kết không khớp.|The linked request's farm or week does not match.
NOTICE_NOT_READY|일정 게시 후 고지를 발행할 수 있습니다.|Chỉ phát hành thông báo sau khi công bố lịch.|Publish the schedule before issuing a notice.
PROPOSED_TIME_REQUIRED|변경 희망시각을 입력해 주세요.|Nhập thời gian sửa đề xuất.|Enter a proposed revised delivery time.
PUBLISHED_PLAN_REQUIRED|먼저 승인된 관개 계획을 게시해 주세요.|Công bố kế hoạch tưới đã duyệt trước.|Publish an approved irrigation plan first.
WEEK_NOT_FOUND|대상 주차를 찾을 수 없습니다.|Không tìm thấy tuần tương ứng.|The target week was not found.
ALREADY_STOPPED|이미 중단 기록이 있습니다.|Đã có hồ sơ dừng.|A stop has already been recorded.
CASE_NOT_OPEN|처리 중인 신고인지 확인해 주세요.|Kiểm tra phản ánh còn mở.|Check that this case is still open.
CROP_SOURCE_MISMATCH|작물과 비교기준 출처가 일치하지 않습니다.|Cây trồng và nguồn tham chiếu không khớp.|The crop and reference source do not match.
INVALID_SALINITY|염도 수치와 단위를 확인해 주세요.|Kiểm tra số đo và đơn vị độ mặn.|Check the salinity measurement and unit.
POLICY_EVIDENCE_REQUIRED|비교기준의 출처·검토 증빙이 필요합니다.|Cần nguồn và chứng từ xét chuẩn tham chiếu.|Reference source and review evidence are required.
RESUME_AUTHORIZATION_REQUIRED|운영자의 승인된 재개 절차가 필요합니다.|Cần quy trình khởi động lại đã duyệt.|An authorized operator restart procedure is required.
RESUME_VERIFICATION_REQUIRED|수질 재측정과 시설 검사를 먼저 확인해 주세요.|Xác nhận đo lại chất lượng và kiểm tra công trình trước.|Confirm water retesting and facility inspection first.
STOP_AUTHORIZATION_REQUIRED|운영자의 승인된 중단 절차가 필요합니다.|Cần quy trình dừng đã duyệt.|An authorized operator stop procedure is required.
CASE_APPROVED_ACCOUNT|공동 사건을 접수하거나 처리하려면 해당 역할의 승인된 계정으로 로그인하세요.|Đăng nhập bằng tài khoản đã duyệt cho vai trò tương ứng để gửi hoặc xử lý hồ sơ.|Sign in with an approved account for your role to submit or handle a shared case.
CASE_PROPOSED_TIME|변경 제안 일정|Lịch thay đổi đề xuất|Proposed revised time
CASE_PUBLISH_REASON|게시 사유|Lý do công bố|Publication reason
CASE_APPROVAL_REASON|변경 일정 승인 근거|Căn cứ phê duyệt lịch sửa|Reason for approving the revised schedule
CASE_APPROVAL_PLAN_CHANGED|제안 당시의 관개 계획이 바뀌었습니다. 현재 계획을 확인한 뒤 펌프 운영자에게 변경안을 다시 확인해 달라고 요청해 주세요.|Kế hoạch tưới lúc đề xuất đã thay đổi. Kiểm tra kế hoạch hiện tại và yêu cầu người vận hành bơm rà soát lại đề xuất.|The irrigation plan changed after this proposal. Check the current plan and ask the pump operator to review the proposal again.
CASE_REFERENCE|접수번호|Mã hồ sơ|Case ID
CASE_OPEN_SCHEDULE|전체 관개 시간표 보기|Xem toàn bộ lịch tưới|View all irrigation schedules
CASE_HISTORY_ACTION|처리 내역|Nội dung xử lý|Action
CASE_HISTORY_TIME|처리 시각|Thời gian xử lý|Action time
CASE_HISTORY_RAW|감사 원본 기록|Hồ sơ kiểm toán gốc|Raw audit record
CASE_LINKED_REQUEST|연결된 급수 요청|Yêu cầu cấp nước được liên kết|Linked water request
CASE_REPORTED_SALINITY|신고 염도·계측 출처 (독립 검증 전)|Độ mặn và nguồn đo trong phản ánh (chưa xác minh độc lập)|Reported salinity and measurement source (pending independent review)
CASE_FARMER_REPLY|농가 회신|Phản hồi của nông hộ|Farmer reply
CASE_REPLY_CONFIRMED|농가 확인 완료|Nông hộ đã xác nhận|Farmer confirmed
CASE_REPLY_DISPUTED|농가 이의제기 접수|Đã nhận khiếu nại của nông hộ|Farmer dispute received
CASE_OPERATOR_EVIDENCE|현장 확인 내용과 증빙|Kết quả kiểm tra hiện trường và chứng từ|Field observations and evidence
CASE_OPERATOR_CHECKS|펌프 가동, 수위·안전범위, 수로 연결, 공급 가능량, 예상 이동시간, 필요 시한 내 도달 여부를 기록하세요. 확인되지 않은 항목은 미확인으로 적으세요.|Ghi khả năng chạy bơm, mực nước và giới hạn an toàn, kết nối kênh, lượng nước có thể cấp, thời gian truyền nước và khả năng đến đúng hạn. Đánh dấu mục chưa xác minh.|Record pump availability, water level and safe range, canal connectivity, available volume, travel time and whether water can arrive by the deadline. Mark unverified items.
CASE_APPROVED_DELAY|승인 급수계획과 대조해 지연을 확인함|Đã xác nhận chậm cấp đối chiếu với kế hoạch duyệt|Delay confirmed against the approved delivery plan
CASE_CONNECTION|수로 연결 검토|Kiểm tra kết nối kênh|Canal connection review
CASE_CONNECTED|연결 확인|Đã xác nhận kết nối|Connection confirmed
CASE_DISCONNECTED|연결되지 않음|Không có kết nối|Disconnected
CASE_FACILITY|펌프·시설 상태 검토|Kiểm tra tình trạng bơm và công trình|Pump and facility review
CASE_AVAILABLE|가동 가능 확인|Đã xác nhận có thể vận hành|Availability confirmed
CASE_UNAVAILABLE|가동 불가|Không thể vận hành|Unavailable
CASE_COOPERATIVE_REASON_HINT|5자 이상 필수|Bắt buộc ít nhất 5 ký tự|At least 5 characters required
CASE_TRIAGE_NEXT|긴급도 판정을 저장하면 이 카드에서 수로 연결과 시설 상태를 선택할 수 있습니다.|Sau khi lưu phân loại ưu tiên, có thể chọn kết nối kênh và tình trạng công trình trên thẻ này.|Save the priority assessment to select the canal connection and facility status on this card.
CASE_FEASIBILITY_HANDOFF|저장 완료. 다음 담당자는 펌프 운영자입니다. 역할 바꾸기 → 펌프 운영자 → 급수 요청·처리 확인에서 같은 접수번호의 운영 결정을 기록하세요.|Đã lưu. Người vận hành bơm ghi quyết định cho cùng mã hồ sơ trong mục Yêu cầu và xử lý cấp nước sau khi đổi vai trò.|Saved. Switch to Pump operator, open Requests and deliveries, and record the operating decision for this case.
CASE_WATER_QUALITY|수질 확인 필요 여부|Có cần xác minh chất lượng nước hay không|Water quality check needed
`;
 const phrases=`
기간|Kỳ|Period
셀| ô| cells
초단기|Vụ rất ngắn|Very short season
중단기|Vụ ngắn-trung bình|Short to medium season
중기 향미|Lúa thơm trung vụ|Medium-season aromatic
중장기|Vụ trung-dài|Medium to long season
품종별 근거 없음|Chưa có căn cứ riêng cho giống|No cultivar-specific evidence
참고| (tham chiếu)| (reference)
행 통합| dòng đã tích hợp| rows integrated
행| dòng| rows
기본 CSV|CSV gốc|Base CSV
Kc·효율·손실계수 · 출처 유지|Kc, hiệu suất và hệ số tổn thất; giữ nguồn|Kc, efficiency and loss factors; sources retained
선택 기간 기후자료|Dữ liệu khí hậu trong kỳ đã chọn|Climate data for the selected period
내장 계획기후 + 최근 API 갱신|Khí hậu kế hoạch tích hợp + cập nhật API gần đây|Built-in planning climate plus recent API updates
작물별 Kc|Kc theo cây trồng|Crop-specific Kc
선택 기간 강우량|Lượng mưa trong kỳ đã chọn|Rainfall for the selected period
선택 기간 강우|Lượng mưa trong kỳ đã chọn|Rainfall for the selected period
입력된 날짜의 유효 기후일 합계|Tổng các ngày khí hậu hợp lệ trong kỳ nhập|Sum of valid climate days within the entered dates
벼 표면 관개 효율|Hiệu suất tưới mặt ruộng lúa|Rice surface irrigation efficiency
과수 점적 관개 효율|Hiệu suất tưới nhỏ giọt cây ăn quả|Orchard drip irrigation efficiency
공통 수로 손실|Tổn thất kênh dùng chung|Common conveyance loss
유효우량|Mưa hữu hiệu|Effective rainfall
USDA-SCS (월별)|USDA-SCS (theo tháng)|USDA-SCS (monthly)
관측·검증 상태|Trạng thái quan trắc và xác minh|Observation and verification status
계획용 대리치|Giá trị đại diện cho kế hoạch|Planning proxy
단계 / 적용 기간|Giai đoạn / kỳ áp dụng|Stage / applicable period
데이터 유형|Loại dữ liệu|Data type
API 과거 재분석 · 현장 관측소 아님 · 1940년부터 제공|API tái phân tích lịch sử; không phải trạm tại ruộng; có từ 1940|Historical reanalysis API; not an on-site station; available since 1940
단기 예보 · 현재일부터 최대 16일|Dự báo ngắn hạn; tối đa 16 ngày từ hiện tại|Short-range forecast; up to 16 days from the current date
선택|Đã chọn|Selected
주| tuần| weeks
미산출|Chưa tính|Uncalculated
근사 대표점|Điểm đại diện ước lượng|Approximate representative location
내장 기후 DB|Cơ sở dữ liệu khí hậu tích hợp|Built-in climate database
월별 평년값|Giá trị khí hậu trung bình tháng|Monthly climate normals
평년기후는 계획 추정치이며 실측·예보가 아닙니다|Khí hậu trung bình là ước tính lập kế hoạch, không phải đo thực tế hoặc dự báo|Climate normals are planning estimates, not observations or forecasts
평년기후 기반 계획량 · 실측 취수량 아님|Kế hoạch theo khí hậu trung bình; không phải lượng lấy đo thực|Climate-normal plan; not measured intake
평년기후 기반 계획 추정|Ước tính kế hoạch theo khí hậu trung bình|Climate-normal planning estimate
월별 평년기후 계획 추정 포함 · 실제 취수량 계측값 아님|Có ước tính khí hậu trung bình tháng; không phải số đo lấy nước thực tế|Includes monthly climate-normal estimates; not measured actual intake
평년기후|Khí hậu trung bình|Climate normals
최근 API 오류(로컬 DB로 계속 계산)|Lỗi API gần đây (tiếp tục tính bằng dữ liệu cục bộ)|Recent API error (continuing with local climate data)
내장 CSV + 최근 API 갱신|CSV tích hợp + cập nhật API gần đây|Built-in CSV plus recent API updates
출처:|Nguồn:|Source:
캘린더:|Lịch:|Calendar:
최근 API|API gần đây|Recent API
저장 API|API đã lưu|Stored API
미확보|Chưa có dữ liệu|Unavailable
농가 기준 집계|Tổng theo nông hộ|Farm-based totals
계산 가능 셀|Ô đủ dữ liệu tính|Calculable cells
계획용 기후자료가 모두 있는 7일만 합산|Chỉ cộng tuần có đủ 7 ngày dữ liệu khí hậu kế hoạch|Sum only weeks with all seven planning-climate days
계획 취수량 합계|Tổng lượng lấy nước kế hoạch|Total planned intake
계산 가능한 셀만 · 모델 계산량, 실측 아님|Chỉ ô tính được; ước tính mô hình, không phải đo thực|Calculable cells only; model estimates, not measurements
미산출/부분 셀|Ô chưa tính/một phần|Uncalculated/partial cells
0으로 대체하지 않음|Không thay bằng 0|Not replaced with zero
일별|Theo ngày|Daily
관개 의사결정|Quyết định tưới|Irrigation decisions
초단기참고|Tham chiếu vụ rất ngắn|Very short-season reference
중단기참고|Tham chiếu vụ ngắn-trung bình|Short to medium-season reference
중기 향미참고|Tham chiếu lúa thơm trung vụ|Medium-season aromatic reference
중장기참고|Tham chiếu vụ trung-dài|Medium to long-season reference
품종별 근거 없음참고|Chưa có căn cứ riêng cho giống|No cultivar-specific evidence reference
품종별 매트릭스 미수록|Giống chưa có trong ma trận|Cultivar absent from matrix
그룹|Nhóm|Group
물수요|Nhu cầu nước|Water demand
일차| ngày sau gieo| days after sowing
추정 수확기간 경과|Đã qua kỳ thu hoạch ước tính|Estimated harvest period elapsed
실제 수확여부 확인|Kiểm tra thu hoạch thực tế|Check actual harvest status
기후|Khí hậu|Climate
계획자료 필요|Cần dữ liệu lập kế hoạch|Planning data required
적용 정보 없음|Chưa có thông tin áp dụng|Application information unavailable
부분|Một phần|Partial
주요 페이지|Điều hướng chính|Main navigation
공급|Nguồn cung|Supply
배분|Phân bổ|Allocation
작물|Cây trồng|Crop
계산 가능한 RMU·주|RMU/tuần đủ dữ liệu tính|Calculable RMU-weeks
16주 공급 가능량|Nguồn cung có thể dùng trong 16 tuần|Available supply over 16 weeks
산출 요청량|Lượng yêu cầu đã tính|Calculated requested volume
신고 없음|Chưa có phản ánh|No cases
수정 사항 저장하고 캘린더 보기|Lưu thay đổi và xem lịch|Save changes and view calendar
염도|Độ mặn|Salinity
단위|Đơn vị|Unit
계획용 시뮬레이션|Mô phỏng lập kế hoạch|Planning simulation
적용|Áp dụng|Apply
지도 환산 면적|Diện tích ước tính từ bản đồ|Map-derived area estimate
경계 출처|Nguồn ranh giới|Boundary source
사용자가 올린 사진의 파란 분할선|Đường chia màu xanh trên ảnh người dùng|Blue dividing lines on the user's image
사진의 파란 선을 지리 참조해 그린 경계|Ranh giới vẽ theo đường xanh được tham chiếu địa lý từ ảnh|Boundary traced from the georeferenced blue lines in the image
사진·지도 정합 오차가 있어 공식 RMU/GIS 측량 경계나 농가 필지·취수 시설 관할을 뜻하지 않습니다.|Có sai số ghép ảnh/bản đồ; đây không phải ranh giới đo đạc RMU/GIS chính thức, thửa ruộng hay phạm vi quản lý công trình lấy nước.|Image alignment has uncertainty; this is not an official RMU/GIS survey boundary, farm parcel or intake jurisdiction.
사유|Lý do|Reason
고지|Thông báo|Notice
작기 종료|Mùa vụ kết thúc|Crop season ended
구역을 선택하면 시연 감독 상태를 표시합니다.|Chọn khu vực để xem giám sát trình diễn.|Select an area to view demo supervision status.
Hậu강|Sông Hậu|Hậu River
논|Ruộng|Field
요청량을 기준으로 배분률을 표시합니다.|Hiển thị tỷ lệ phân bổ so với yêu cầu.|Shows allocation as a share of requested volume.
막대는|Thanh biểu đồ|Bars
공급자료가 있는 RMU|RMU có dữ liệu nguồn cung|RMUs with supply data
공급자료 등록 RMU의 수요 (m³)|Nhu cầu RMU có dữ liệu cung (m³)|Demand in RMUs with supply data (m³)
공급자료 미등록 RMU의 수요 (m³)|Nhu cầu RMU thiếu dữ liệu cung (m³)|Demand in RMUs without supply data (m³)
농가 수요 일부 미산출로 보류한 요청량 (m³)|Lượng yêu cầu tạm giữ do thiếu một phần nhu cầu (m³)|Requested volume held for incomplete farm demand (m³)
농가 수요 미산출 건수|Số hồ sơ nhu cầu chưa tính|Uncalculated farm demand records
전체 요청 수요 (m³)|Tổng nhu cầu yêu cầu (m³)|Total requested demand (m³)
공급자료 없음 · 계산 보류|Thiếu dữ liệu cung; tạm dừng tính|Supply data missing; calculation held
공급자료 없음|Thiếu dữ liệu cung|Supply data missing
수요 미산출로 RMU 배분 보류|Tạm giữ phân bổ RMU do chưa tính nhu cầu|RMU allocation held for uncalculated demand
농가 수요 미산출·RMU 보류|Chưa tính nhu cầu nông hộ; tạm giữ RMU|Farm demand uncalculated; RMU held
공급/수요 확인 보류|Chờ xác minh cung/cầu|Supply/demand verification pending
공급 미등록|Chưa ghi nguồn cung|Supply unrecorded
현장 계량 입력|Số đo hiện trường đã nhập|Field metering entered
기타는 계획/추정|Còn lại là kế hoạch/ước tính|Others are plans/estimates
지표 / 주차|Chỉ số / tuần|Metric / week
부분 집계|Tổng một phần|Partial total
R 위험가중 미충족률|R: tỷ lệ thiếu có trọng số rủi ro|R: risk-weighted unmet ratio
W 대기 미충족 노출|W: thiếu nước theo thời gian chờ|W: waiting-related unmet exposure
I 미충족 불균형|I: bất bình đẳng thiếu nước|I: unmet-demand inequality
F 80% 미충족 격차|F: chênh lệch thiếu so với 80%|F: unmet gap against 80%
종합 점수 · 낮을수록 좋음|Điểm tổng hợp; thấp hơn tốt hơn|Combined score; lower is better
위험 · 대기|Rủi ro · chờ|Risk · wait
요청 없음|Không có yêu cầu|No request
미평가|Chưa đánh giá|Unassessed
수요 미산출|Nhu cầu chưa tính|Demand uncalculated
계산 보류|Tạm dừng tính|Calculation held
미계산|Chưa tính|Not calculated
공급자료|Dữ liệu nguồn cung|Supply data
요청|Yêu cầu|Request
추정|Ước tính|Estimate
건| hồ sơ| records
점| điểm| points
배|×|×
V61 AWD · 공동펌프 감독|V61 AWD · giám sát bơm chung|V61 AWD · shared pump supervision
Supabase 운영·공유 모드에서는 추가 감독기록의 서버 저장 및 권한 검증이 연결되지 않았습니다. 해당 시연 입력은 비활성화했습니다. 기존 급수 요청·공급·배분·계정 권한은 그대로 사용합니다.|Trong chế độ Supabase dùng chung, hồ sơ giám sát V61 bổ sung chưa có lưu máy chủ và kiểm tra quyền; đã tắt nhập trình diễn đó. Yêu cầu, cấp nước, phân bổ và quyền tài khoản hiện có vẫn hoạt động.|In shared Supabase mode, additional V61 supervision records do not have server persistence and permission checks; those demo inputs are disabled. Existing requests, delivery, allocation and account permissions remain available.
급수 위험 신고 처리|Xử lý phản ánh rủi ro cấp nước|Delivery risk case handling
신고 접수·긴급도 판정|Tiếp nhận và phân loại khẩn cấp|Receive and triage case
시설·공급 가능성 검토 저장|Lưu đánh giá công trình và khả năng cấp|Save facility and supply review
시설·공급 가능성 검토|Xét công trình và khả năng cấp|Review facility and supply feasibility
현장 재검토 요청|Yêu cầu kiểm tra lại hiện trường|Request field recheck
사건 종료|Đóng hồ sơ|Close case
운영 결정 기록|Ghi quyết định vận hành|Record operating decision
일정 변경안 제출|Nộp đề xuất đổi lịch|Propose schedule change
기존 가동기록 연결|Liên kết hồ sơ bơm hiện có|Link existing operation record
일정 변경 승인·게시|Duyệt và công bố lịch sửa|Approve and publish schedule change
독립 급수이행 검토|Xét thực cấp độc lập|Review delivery independently
시정·재측정 요청|Yêu cầu khắc phục/đo lại|Request correction or remeasurement
해결 확인|Xác nhận giải quyết|Confirm resolution
변경 안내 확인|Xác nhận thông báo sửa|Acknowledge schedule change
급수 결과 확인|Xác nhận kết quả cấp nước|Acknowledge delivery result
급수 결과 이의제기|Khiếu nại kết quả cấp nước|Dispute delivery result
해결 결과 확인|Xác nhận kết quả giải quyết|Acknowledge resolution
이의제기|Khiếu nại|Dispute
앱·종이 변경 고지 새로 발행|Phát hành lại thông báo ứng dụng/giấy|Issue a new app/paper change notice
현장 염도·시설안전 독립 검증|Xác minh độc lập độ mặn và an toàn công trình|Independently review salinity and facility safety
재측정·시설검사 후 재개 검토|Xét khởi động lại sau đo lại và kiểm tra|Review restart after remeasurement and inspection
운영권자 실제 중단 기록|Ghi dừng thực tế bởi người có quyền|Record operator-authorized stop
운영권자 실제 재개 기록|Ghi khởi động lại thực tế|Record operator-authorized restart
원 계획:|Kế hoạch gốc:|Original plan:
계획 버전|Phiên bản kế hoạch|Plan version
게시된 변경 일정:|Lịch sửa đã công bố:|Published revised time:
공급불가·대체조치 검토|Không thể cấp; xét phương án thay thế|Cannot supply; review alternatives
승인자|Người duyệt|Approved by
게시|Công bố|Published
급수이행:|Thực hiện cấp nước:|Delivery compliance:
원인|Nguyên nhân|Cause
수질/시설 검토:|Xét chất lượng/công trình:|Quality/facility review:
실제 가동상태|Trạng thái vận hành thực tế|Actual operating state
중단·재개 실행기록 없음|Chưa có ghi dừng/khởi động lại|No executed stop or restart recorded
사건 변경·감사 이력|Lịch sử thay đổi và kiểm toán|Case change and audit history
OVERDUE — 시범 처리목표 경과, 담당자 재확인 필요. 법정 위반 판정 아님.|Quá mục tiêu xử lý thí điểm; cần kiểm tra lại. Không phải kết luận vi phạm pháp luật.|Pilot response target elapsed; recheck required. This is not a finding of a legal violation.
요청 시각|Thời gian yêu cầu|Requested time
필요 마감|Hạn cần nước|Required by
운영자 결정:|Quyết định vận hành:|Operator decision:
처리 사유·확인 증빙|Lý do xử lý và chứng từ|Handling reason and evidence
필수 증빙 및 판단 근거|Chứng từ và căn cứ bắt buộc|Required evidence and rationale
운영안|Phương án vận hành|Operating decision
변경 희망시각|Thời gian sửa đề xuất|Proposed revised time
시정 재확인 예정|Dự kiến kiểm tra lại|Corrective recheck time
수질 독립 검증 입력|Nhập xác minh chất lượng độc lập|Independent water quality review
현장 염도|Độ mặn hiện trường|Field salinity
측정 전이면 공란|Để trống nếu chưa đo|Leave blank if unmeasured
측정 위치|Vị trí đo|Measurement location
측정 출처|Nguồn đo|Measurement source
측정시각|Thời điểm đo|Measurement time
재배 작물|Cây trồng|Crop
생육단계|Giai đoạn sinh trưởng|Growth stage
공식 지역 경보|Cảnh báo chính thức địa phương|Official regional alert
현장값과 공식자료 불일치|Số đo hiện trường khác dữ liệu chính thức|Field and official data conflict
현장 중단·재개 실행 증빙|Chứng từ dừng/khởi động lại thực tế|Evidence of executed stop/restart
중단/재개 시각|Thời gian dừng/khởi động lại|Executed stop/restart time
승인 절차 ID|Mã quy trình phê duyệt|Approved procedure ID
재개 조건|Điều kiện khởi động lại|Restart conditions
수질 재측정 확인|Xác nhận đo lại chất lượng|Water quality remeasurement confirmed
시설 안전점검 확인|Xác nhận kiểm tra an toàn công trình|Facility safety inspection confirmed
재측정 염도|Độ mặn đo lại|Retested salinity
재측정 단위|Đơn vị đo lại|Retest unit
재측정시각|Thời điểm đo lại|Retest time
회신·이의 사유|Phản hồi và lý do khiếu nại|Reply or dispute reason
확인 내용 또는 이의 사유|Nội dung xác nhận hoặc lý do khiếu nại|Acknowledgement or dispute reason
물 부족·급수 지연·염수 위험 신고|Báo thiếu nước, chậm cấp hoặc nguy cơ mặn|Report shortage, delayed delivery or salinity risk
담당 RMU에 접수되며 접수시각은 서버에서 기록됩니다. 신고만으로 공급·중단이 승인되지 않습니다.|Tiếp nhận tại RMU phụ trách, máy chủ ghi thời gian. Phản ánh không tự phê duyệt cấp hay dừng bơm.|The assigned RMU receives the case; the server records receipt time. Reporting alone does not authorize supply or stopping.
신고 유형|Loại phản ánh|Case type
기존 급수 요청 연결(선택)|Liên kết yêu cầu cấp hiện có (tùy chọn)|Link an existing water request (optional)
연결 안 함|Không liên kết|No link
희망 급수시각|Thời gian cấp mong muốn|Requested delivery time
농업상 필요 마감시각|Hạn cần cho canh tác|Agronomic deadline
현장 내용|Mô tả hiện trường|Field description
안전 긴급 현장 확인 요청(우선 연락)|Yêu cầu kiểm tra an toàn khẩn cấp (ưu tiên liên hệ)|Request urgent safety field check (priority contact)
염도 측정자료(없으면 미확인)|Số đo độ mặn (chưa có thì chưa xác minh)|Salinity measurements (unverified if absent)
공동 사건으로 신고 접수|Gửi hồ sơ phản ánh dùng chung|Submit shared case
지역·작물·생육단계별 수질 비교기준 등록 (법정기준 자동인증 아님)|Đăng ký chuẩn đối chiếu theo vùng/cây/giai đoạn (không tự chứng nhận pháp lý)|Register regional crop/stage quality references (no automatic legal certification)
현장 확정 단계|Giai đoạn đã xác nhận hiện trường|Field-confirmed growth stage
염도 기준값|Ngưỡng độ mặn tham chiếu|Salinity reference threshold
규정·지침 출처|Nguồn quy định/hướng dẫn|Rule or guidance source
원본 근거·검토 이력|Căn cứ gốc và lịch sử xét|Original evidence and review history
버전으로 기준 등록|Đăng ký phiên bản tham chiếu|Register reference version
전화·종이 접수 대상 농가|Nông hộ phản ánh qua điện thoại/giấy|Farm reporting by phone or paper
대리 접수 출처|Kênh tiếp nhận thay|Proxy intake channel
협동조합 대리 신고 접수 [전화·종이]|Hợp tác xã nhận thay [điện thoại/giấy]|Cooperative proxy intake [phone/paper]
급수 위험 신고·처리함|Hộp phản ánh rủi ro cấp nước|Delivery risk case inbox
단일 caseId · 공용 서버기록 · 원 급수요청은 linkedRequestId로만 연결|Một caseId · hồ sơ máy chủ dùng chung · yêu cầu gốc chỉ liên kết qua linkedRequestId|One caseId · shared server records · original request linked only through linkedRequestId
[가정·시연] 공개 시연계정은 실제 사건 쓰기·승인 불가.|[Giả định/trình diễn] Tài khoản công khai không ghi hoặc duyệt hồ sơ thực.|[Demo assumption] Public demo accounts cannot write or approve live cases.
접수된 사건 없음|Chưa có hồ sơ tiếp nhận|No received cases
서버 사건 기록 확인 중|Đang tải hồ sơ máy chủ|Loading server case records
내 신고 처리 결과|Kết quả phản ánh của tôi|My case outcomes
운영자 확인 대기|Chờ người vận hành xác nhận|Awaiting operator review
급수 불이행·시정 검토|Xét không tuân thủ và khắc phục|Delivery failure and corrective review
독립 검토 사건 없음|Chưa có hồ sơ cần xét độc lập|No independent review cases
대상 농가와 신고일에 대응하는 게시 주차가 없습니다.|Không có tuần công bố khớp nông hộ và ngày phản ánh.|No published week matches this farm and case date.
`;
 root.MekongI18n.register(rows.trim().split('\n').map(r=>r.split('|')));
 for(const row of phrases.trim().split('\n'))root.MekongI18n.add(...row.split('|'));
})(window);
