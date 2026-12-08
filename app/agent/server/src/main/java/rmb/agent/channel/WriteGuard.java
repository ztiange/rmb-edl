package rmb.agent.channel;

import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import jakarta.servlet.http.HttpServletRequest;
import rmb.app.common.ApiRejection;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.AgentTokenService;

/**
 * 写侧的最后一道门：确认（D7）。
 *
 * 受这条门约束的是「替员工落锤」的动作——提交、批准、驳回、声明、匹配、解除。
 * 正式环境里确认必须发生在员工自己的页面通道上，助手只能提议；在开发测试阶段有两种例外：
 *
 * <ol>
 *   <li>rmb.agent.dev-direct-confirm=true：带 confirm 能力的令牌直接确认（静默，无展示）；</li>
 *   <li>rmb.agent.confirm-in-chat=true：先返回服务端生成的待确认摘要，员工看过并用
 *       {@link ConfirmInChat#HEADER} 重试后才落锤（见 {@link ConfirmInChat}）。</li>
 * </ol>
 *
 * 两个开关默认关闭，且只在助手通道内生效：页面通道不读这些属性，所以它们不会把
 * 生产环境的确认边界挪走，只影响本地联调与自动化测试。dev-direct-confirm 优先。
 */
@Component
public class WriteGuard {

    @Autowired
    private ConfirmInChat confirmInChat;

    @Value("${rmb.agent.dev-direct-confirm:false}")
    private boolean devDirectConfirm;

    // 落锤前的确认：没有确认渠道就拒绝，不做「先办了再说」
    public void requireConfirmation(HttpServletRequest request) {
        if (!devDirectConfirm) {
            throw ApiRejection.forbidden("CONFIRM_CHANNEL_REQUIRED",
                    "确认须由员工在系统页面完成；助手只能提议，不能替员工提交或确认");
        }
        requireConfirmScope(request);
    }

    // 会话内确认：没开任何例外时仍按页面确认拒绝；开了确认卡片则要求先看摘要再落锤
    public void requireConfirmation(HttpServletRequest request, String action, String objectType, long objectId,
            String title, List<ConfirmInChat.Item> items) {
        requireConfirmation(request, action, objectType, objectId, title, items, List.of());
    }

    /**
     * 同上的完整版：{@code material} 是没进摘要展示、但决定这次动作结果的材料
     * （如人工匹配的流水组、导入文件的字节摘要）。确认凭据绑定「摘要 + 材料」的哈希，
     * 员工看过之后任一变化都会让重试作废，不能拿旧摘要落锤新内容。
     */
    public void requireConfirmation(HttpServletRequest request, String action, String objectType, long objectId,
            String title, List<ConfirmInChat.Item> items, List<String> material) {
        if (devDirectConfirm) {
            requireConfirmScope(request);
            return;
        }
        if (!confirmInChat.enabled()) {
            throw ApiRejection.forbidden("CONFIRM_CHANNEL_REQUIRED",
                    "确认须由员工在系统页面完成；助手只能提议，不能替员工提交或确认");
        }
        if (request.getHeader(ConfirmInChat.HEADER) != null) {
            confirmInChat.consume(request, action, objectType, objectId, items, material);
            return;
        }
        ConfirmInChat.Confirmation confirmation =
                confirmInChat.propose(request, action, objectType, objectId, title, items, material);
        throw ApiRejection.of(428, "CONFIRM_IN_CHAT_REQUIRED",
                "这一步需要员工确认：" + title + "。请把 confirmation 原样展示给员工，"
                        + "得到认可后再带 " + ConfirmInChat.HEADER + " 重试同一请求",
                Map.of("confirmation", confirmation));
    }

    // 供控制器判断当前是否处于开发直连确认，用于在事实里标注来源
    public boolean devDirectConfirm() {
        return devDirectConfirm;
    }

    // 当前会话的确认档位（直接读回，助手不再从 scopes 推断能不能落锤）：
    //   direct  —— 开发直连确认，需 confirm 能力；
    //   in-chat —— 先回待确认摘要、员工认可后重试，**不要求** confirm 能力；
    //   page    —— 确认只能在员工页面完成，助手只提议。
    public String confirmationMode() {
        if (devDirectConfirm) {
            return "direct";
        }
        return confirmInChat.enabled() ? "in-chat" : "page";
    }

    private void requireConfirmScope(HttpServletRequest request) {
        AgentTokenService.AgentToken token = token(request);
        if (token == null || !token.scopes().contains(AgentScopes.CONFIRM)) {
            throw ApiRejection.forbidden("CONFIRM_SCOPE_REQUIRED",
                    "开发测试的直连确认需要令牌具备 confirm 能力");
        }
    }

    private AgentTokenService.AgentToken token(HttpServletRequest request) {
        Object value = request.getAttribute(AuthInterceptor.REQUEST_AGENT_TOKEN);
        return value instanceof AgentTokenService.AgentToken token ? token : null;
    }
}
