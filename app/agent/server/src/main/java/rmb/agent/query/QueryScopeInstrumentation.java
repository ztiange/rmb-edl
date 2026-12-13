package rmb.agent.query;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import graphql.execution.instrumentation.InstrumentationState;
import graphql.execution.instrumentation.SimplePerformantInstrumentation;
import graphql.execution.instrumentation.parameters.InstrumentationFieldFetchParameters;
import graphql.schema.DataFetcher;
import graphql.schema.GraphQLFieldDefinition;
import rmb.app.common.ApiRejection;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.AgentTokenService;
import rmb.agent.channel.AuthInterceptor;
import rmb.app.core.token.RequiresAgentScope;

/**
 * 泛化查询的 Scope 门禁（TECH-20261213-01 P2）。
 *
 * GraphQL 端点是函数式路由，Controller 方法注解不在 MVC handler 上；
 * 这里在字段取数前按根查询方法上的 @RequiresAgentScope 判定令牌能力，
 * 与 AuthInterceptor 对普通端点的判定同一份注解口径。关系级 RBAC 在 QueryAccess。
 */
@Component
public class QueryScopeInstrumentation extends SimplePerformantInstrumentation {

    @Autowired
    private jakarta.servlet.http.HttpServletRequest request;

    @Override
    public DataFetcher<?> instrumentDataFetcher(DataFetcher<?> dataFetcher,
            InstrumentationFieldFetchParameters parameters, InstrumentationState state) {
        GraphQLFieldDefinition field = parameters.getEnvironment().getFieldDefinition();
        if (!(parameters.getEnvironment().getParentType() instanceof graphql.schema.GraphQLNamedType named)
                || !"Query".equals(named.getName())) {
            return dataFetcher;
        }
        RequiresAgentScope scope = scopeOf(field.getName());
        if (scope == null) {
            return dataFetcher;
        }
        return environment -> {
            AgentTokenService.AgentToken token = (AgentTokenService.AgentToken) request
                    .getAttribute(AuthInterceptor.REQUEST_AGENT_TOKEN);
            if (token == null || !token.scopes().contains(scope.value())) {
                throw ApiRejection.forbidden("AGENT_SCOPE_REQUIRED",
                        "助手令牌缺少所需能力：" + scope.value());
            }
            return dataFetcher.get(environment);
        };
    }

    private RequiresAgentScope scopeOf(String queryName) {
        for (java.lang.reflect.Method method : QueryGraphController.class.getDeclaredMethods()) {
            if (method.isAnnotationPresent(
                    org.springframework.graphql.data.method.annotation.QueryMapping.class)
                    && method.getName().equals(queryName)) {
                return method.getAnnotation(RequiresAgentScope.class);
            }
        }
        return null;
    }
}
