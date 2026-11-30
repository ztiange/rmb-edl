package rmb.agent.channel;

import java.util.List;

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
 * 正式环境里确认必须发生在员工自己的页面通道上，助手只能提议；在开发测试阶段，
 * 可以用 rmb.agent.dev-direct-confirm=true 让带 confirm 能力的令牌直接确认。
 *
 * 开关默认关闭，且只在助手通道内生效：页面通道不读这个属性，所以它不会把
 * 生产环境的确认边界挪走，只影响本地联调与自动化测试。
 */
@Component
public class WriteGuard {

    @Value("${rmb.agent.dev-direct-confirm:false}")
    private boolean devDirectConfirm;

    // 落锤前的确认：没有确认渠道就拒绝，不做「先办了再说」
    public void requireConfirmation(HttpServletRequest request) {
        if (!devDirectConfirm) {
            throw ApiRejection.forbidden("CONFIRM_CHANNEL_REQUIRED",
                    "确认须由员工在系统页面完成；助手只能提议，不能替员工提交或确认");
        }
        AgentTokenService.AgentToken token = token(request);
        if (token == null || !token.scopes().contains(AgentScopes.CONFIRM)) {
            throw ApiRejection.forbidden("CONFIRM_SCOPE_REQUIRED",
                    "开发测试的直连确认需要令牌具备 confirm 能力");
        }
    }

    // 供控制器判断当前是否处于开发直连确认，用于在事实里标注来源
    public boolean devDirectConfirm() {
        return devDirectConfirm;
    }

    private AgentTokenService.AgentToken token(HttpServletRequest request) {
        Object value = request.getAttribute(AuthInterceptor.REQUEST_AGENT_TOKEN);
        return value instanceof AgentTokenService.AgentToken token ? token : null;
    }
}
