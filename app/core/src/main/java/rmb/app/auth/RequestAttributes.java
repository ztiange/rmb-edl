package rmb.app.auth;

/**
 * 请求与会话属性的单一来源。
 *
 * 两个通道都由自己的门禁把「当前请求代表哪个账号」放进请求属性，
 * 下游（审计、身份桥、控制器）只读这里约定的键，避免各通道各写一份字符串。
 */
public final class RequestAttributes {

    /** 当前请求代表的账号（{@code Account} 实例）：会话门禁与令牌门禁都写这里。 */
    public static final String ACCOUNT = "rmb.account";

    /** 人工会话里的账号标识（浏览器通道）。 */
    public static final String SESSION_ACCOUNT_ID = "accountId";

    /** 开发免密登录标记：会话跳过待首改门禁，但不改变账号状态。 */
    public static final String SESSION_DEV_LOGIN = "devQuickLogin";

    private RequestAttributes() {
    }
}
